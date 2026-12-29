import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { RITTLER, STATUS_COLORS } from '@/components/sprint/sprintConfig';
import { useArbeitszeitAktiv } from '@/lib/arbeitszeit/useAnwesenheit';
import { ART, STATUS_TEXT, allesNeuLaden, rufe, tagText, zeitraumText } from '@/lib/arbeitszeit/abwesenheiten';
import { saldo } from '@/lib/arbeitszeit/wienZeit';
import { antragText } from './AnwesenheitsAntraege';
import Bestaetigung from './Bestaetigung';

// Freigaben zu Arbeitszeit und Urlaub, oben auf der Seite „Freigaben“.
// Der Server sortiert vor (Belege: Tool geöffnet, gemessene Buchung, Zeitbestätigung) und liefert der
// Vertretung weder Arztbesuche noch Krankmeldungen noch ihre eigenen Anträge.

const Marke = ({ children, ton }) => {
  const f = ton === 'warnung' ? [STATUS_COLORS.attention, STATUS_COLORS.attentionSurface] : ton === 'gut' ? [STATUS_COLORS.doneText, STATUS_COLORS.doneSurface] : [RITTLER.textSecondary, RITTLER.surface];
  return <span className="inline-block text-xs font-semibold px-1.5 py-0.5 rounded-[2px]" style={{ color: f[0], backgroundColor: f[1] }}>{children}</span>;
};
const Block = ({ titel, zusatz, rechts, children }) => (
  <section className="bg-white rounded border border-border">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 border-b border-border">
      <h2 className="text-section uppercase">{titel}</h2>
      {zusatz && <span className="text-xs text-muted-foreground">{zusatz}</span>}
      {rechts && <span className="ml-auto">{rechts}</span>}
    </div>
    <div className="divide-y divide-border">{children}</div>
  </section>
);

function Zeile({ a, text, grund, marken, busy, onEntscheiden, zusatz }) {
  const [nein, setNein] = useState(false);
  const [kommentar, setKommentar] = useState('');
  return (
    <div className="px-4 py-3 flex flex-wrap items-start gap-3">
      <div className="flex-1 min-w-[240px] space-y-1">
        <p className="text-sm"><b>{a.person_name}</b> · {text}</p>
        {grund && <p className="text-xs text-muted-foreground">„{grund}“</p>}
        <div className="flex flex-wrap gap-1.5 items-center">{marken}{zusatz}</div>
      </div>
      {nein ? (
        <form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); onEntscheiden('abgelehnt', kommentar); }}>
          <Input autoFocus className="h-8 w-[220px]" placeholder="Warum nicht?" aria-label="Begründung" value={kommentar} onChange={(e) => setKommentar(e.target.value)} />
          <Button size="sm" variant="outline" type="submit" disabled={busy || kommentar.trim().length < 3}>Ablehnen</Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setNein(false)}>Abbrechen</Button>
        </form>
      ) : (
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onEntscheiden('genehmigt', '')}>Freigeben</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setNein(true)}>Ablehnen</Button>
        </div>
      )}
    </div>
  );
}

function Vertretung({ v, busy, onSchalten }) {
  return (
    <div className="bg-white rounded border border-border px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="text-sm">
        <p><b>Vertretung: {v.name}</b> {v.aktiv && <Marke ton="gut">aktiv</Marke>}</p>
        <p className="text-xs text-muted-foreground">
          {v.aktiv ? 'Kann jetzt mit freigeben. Arztbesuche, Krankmeldungen und die eigenen Anträge bleiben bei dir.' : 'Schaltet sich ein, sobald du als abwesend eingetragen bist, oder hier von Hand.'}
        </p>
      </div>
      {(v.vonHand || !v.aktiv) && <Button size="sm" variant="outline" disabled={busy} onClick={() => onSchalten(!v.vonHand)}>{v.vonHand ? 'Vertretung beenden' : 'Vertretung einschalten'}</Button>}
    </div>
  );
}

export default function ZeitFreigaben() {
  const { user } = useAuth();
  const aktiv = useArbeitszeitAktiv(user?.email);
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const { data: d, isError, refetch } = useQuery({
    queryKey: ['zeitFreigaben', user?.email],
    enabled: aktiv,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const res = await base44.functions.invoke('zeitantrag', { aktion: 'freigaben' });
      if (res?.data?.fehler) throw new Error(res.data.fehler);
      return res?.data;
    },
  });
  if (!aktiv) return null;
  if (isError) {
    return <div className="bg-white rounded border border-border p-4 text-sm flex items-center justify-between gap-3"><span>Anträge zu Arbeitszeit und Urlaub konnten nicht geladen werden.</span><Button size="sm" variant="outline" onClick={() => refetch()}>Erneut versuchen</Button></div>;
  }
  if (!d?.recht) return null;

  const zeiten = async (ids, entscheidung, kommentar) => {
    setBusy(true);
    const r = await rufe('zeitantrag', { aktion: 'entscheiden', ids, entscheidung, kommentar });
    setBusy(false);
    const f = r.fehler ? [r.fehler] : (r.ergebnis || []).filter((x) => x.fehler).map((x) => x.fehler);
    if (f.length) toast({ variant: 'destructive', description: [...new Set(f)].join(' · ') });
    allesNeuLaden();
  };
  const abwesend = async (id, entscheidung, kommentar) => {
    setBusy(true);
    const r = await rufe('abwesenheit', { aktion: 'entscheiden', id, entscheidung, kommentar });
    setBusy(false);
    if (r.fehler) toast({ variant: 'destructive', description: r.fehler });
    allesNeuLaden();
  };
  const vertretungSchalten = async (an) => {
    setBusy(true);
    try {
      const wert = JSON.stringify({ email: d.vertretung.email, aktiv: an });
      const rows = await base44.entities.Setting.filter({ key: 'arbeitszeit_vertretung' }, 'key', 1);
      await base44.entities.Setting.update(rows[0].id, { value: wert });
    } catch (e) {
      toast({ variant: 'destructive', description: `Nicht gespeichert: ${e?.message || e}` });
    }
    setBusy(false);
    qc.invalidateQueries({ queryKey: ['zeitFreigaben'] });
  };

  const zeitZeile = (a) => (
    <Zeile key={a.id} a={a} busy={busy} text={`${tagText(a.tag)} · ${antragText(a)}`} grund={a.art === 'arzt' ? null : a.grund}
      marken={<>
        <Marke ton={a.unauffaellig ? 'gut' : 'warnung'}>{a.warum}</Marke>
        {a.wirkungMin !== null && a.art !== 'arzt' && a.nachher?.paar !== 'arzt' && a.art !== 'gehen_angeben' && <Marke>{saldo(a.wirkungMin)} h Arbeitszeit</Marke>}
      </>}
      zusatz={a.nachweis_uri ? <Bestaetigung ziel="antrag" eintrag={a} nurAnsehen /> : null}
      onEntscheiden={(e, k) => zeiten([a.id], e, k)} />
  );
  const leer = !d.unauffaellig.length && !d.ansehen.length && !d.abwesenheiten.length && !d.widersprueche?.length;

  return (
    <div className="space-y-4">
      {d.recht === 'vertretung' && (
        <p className="rounded px-4 py-3 text-sm" style={{ backgroundColor: STATUS_COLORS.attentionSurface }}>
          <b>Du vertrittst Alfons bei Arbeitszeit und Urlaub.</b> Deine eigenen Anträge, Arztbesuche und Krankmeldungen bleiben bei ihm.
        </p>
      )}
      {d.recht === 'voll' && d.vertretung && <Vertretung v={d.vertretung} busy={busy} onSchalten={vertretungSchalten} />}
      {leer && <p className="bg-white rounded border border-border px-4 py-3 text-sm text-muted-foreground">Arbeitszeit und Urlaub: keine offenen Anträge.</p>}
      {d.widersprueche?.length > 0 && (
        <Block titel={`Mitarbeiterdaten (${d.widersprueche.length})`} zusatz="Die Person hat ihrem Stand widersprochen">
          {d.widersprueche.map((a) => (
            <div key={a.person_email} className="px-4 py-3 flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-[240px] text-sm"><b>{a.person_name}</b> · „{a.text}“</p>
              <Button asChild size="sm" variant="outline"><Link to={`/sprint/arbeitszeit?daten=${encodeURIComponent(a.person_email)}`}>Prüfen und antworten</Link></Button>
            </div>
          ))}
        </Block>
      )}
      {d.unauffaellig.length > 0 && (
        <Block titel={`Unauffällig (${d.unauffaellig.length})`} zusatz="Kleine Änderung oder im System belegt"
          rechts={<Button size="sm" disabled={busy} onClick={() => zeiten(d.unauffaellig.map((a) => a.id), 'genehmigt', '')}>Alle {d.unauffaellig.length} freigeben</Button>}>
          {d.unauffaellig.map(zeitZeile)}
        </Block>
      )}
      {d.ansehen.length > 0 && <Block titel={`Bitte ansehen (${d.ansehen.length})`} zusatz="Größere Änderung oder kein Beleg">{d.ansehen.map(zeitZeile)}</Block>}
      {d.abwesenheiten.length > 0 && (
        <Block titel={`Urlaub und Freistellung (${d.abwesenheiten.length})`}>
          {d.abwesenheiten.map((a) => (
            <Zeile key={a.id} a={a} busy={busy} text={`${ART[a.art].text}${a.anlass ? ` (${a.anlass})` : ''} · ${zeitraumText(a)}`}
              marken={<>
                <Marke>{a.tage} {a.tage === 1 ? 'Arbeitstag' : 'Arbeitstage'}</Marke>
                {a.restDanach !== null && <Marke ton={a.restDanach < 0 ? 'warnung' : undefined}>danach {String(a.restDanach).replace('.', ',')} Urlaubstage frei</Marke>}
                <Marke ton={a.vertretung_name ? undefined : 'warnung'}>{a.vertretung_name ? `Vertretung ${a.vertretung_name}` : 'ohne Vertretung'}</Marke>
                {a.zugleich.length > 0 ? <Marke ton="warnung">Gleichzeitig weg: {a.zugleich.join(', ')}</Marke> : <Marke ton="gut">Sonst alle da</Marke>}
              </>}
              zusatz={a.nachweis_uri ? <Bestaetigung ziel="abwesenheit" eintrag={a} nurAnsehen /> : null}
              onEntscheiden={(e, k) => abwesend(a.id, e, k)} />
          ))}
        </Block>
      )}
      {(d.krank.length > 0 || d.termine.length > 0) && (
        <Block titel="Zur Kenntnis" zusatz="Krankmeldungen und Arzttermine brauchen hier keine Entscheidung">
          {d.termine.map((a) => (
            <div key={a.id} className="px-4 py-2.5 text-sm"><b>{a.person_name}</b> · Arzttermin {zeitraumText(a)}</div>
          ))}
          {d.krank.map((a) => (
            <div key={a.id} className="px-4 py-2.5 text-sm flex flex-wrap items-center gap-3"><span><b>{a.person_name}</b> · krank {zeitraumText(a)}</span>{a.nachweis_uri && <Bestaetigung ziel="abwesenheit" eintrag={a} nurAnsehen />}</div>
          ))}
        </Block>
      )}
      {d.zuletzt.length > 0 && (
        <details className="bg-white rounded border border-border">
          <summary className="px-4 py-2.5 text-sm cursor-pointer">Zuletzt entschieden ({d.zuletzt.length})</summary>
          <div className="divide-y divide-border border-t border-border">
            {d.zuletzt.map((a) => (
              <div key={a.id} className="px-4 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex-1 min-w-[240px]"><b>{a.person_name}</b> · {a._t === 'zeit' ? `${tagText(a.tag)} · ${antragText(a)}` : `${ART[a.art].text} · ${zeitraumText(a)}`}{a.kommentar ? ` — ${a.kommentar}` : ''}</span>
                <span className="text-xs text-muted-foreground">{STATUS_TEXT[a.status]} von {a.entschieden_name}</span>
                {d.recht === 'voll' && a._t === 'abwesenheit' && a.status === 'genehmigt' && (
                  <button type="button" className="text-xs underline text-muted-foreground" disabled={busy} onClick={() => abwesend(a.id, 'abgelehnt', 'Freigabe zurückgenommen')}>zurücknehmen</button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
