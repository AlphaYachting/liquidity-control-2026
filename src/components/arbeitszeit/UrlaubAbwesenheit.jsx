import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { RITTLER, STATUS_COLORS } from '@/components/sprint/sprintConfig';
import { arbeitstageZwischen, urlaubFreiFuer, modusFuer, tageListe, feiertag, istArbeitstagVon, plusTage, wochentagKey } from '../../../base44/shared/arbeitszeitKern.js';
import { ART, STATUS_TEXT, allesNeuLaden, rufe, tagText, useAbwesenheitStand, vorgangsnummer, zeitraumText } from '@/lib/arbeitszeit/abwesenheiten';
import { dauer, saldo, monatName, monatPlus } from '@/lib/arbeitszeit/wienZeit';
import Bestaetigung from './Bestaetigung';
import KrankDialog from './KrankDialog';

// Reiter „Urlaub & Abwesenheit“ in „Meine Zeiten“: eintragen, eigener Stand, wer ist wann weg, eigene Einträge.
// Kollegen erscheinen nur als „abwesend“ — den Grund liefert der Server gar nicht erst mit.

const Feld = ({ id, text, children }) => (
  <div><Label htmlFor={id}>{text}</Label><div className="mt-1">{children}</div></div>
);
const auswahl = 'h-10 w-full rounded border border-input bg-background px-3 text-sm';
const Kopf = ({ children, rechts }) => (
  <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-border">
    <h2 className="text-section uppercase text-muted-foreground">{children}</h2>{rechts}
  </div>
);
const Etikett = ({ status }) => {
  const f = status === 'genehmigt' ? [STATUS_COLORS.doneText, STATUS_COLORS.doneSurface]
    : status === 'offen' ? [STATUS_COLORS.attention, STATUS_COLORS.attentionSurface]
      : status === 'abgelehnt' ? [STATUS_COLORS.critical, STATUS_COLORS.criticalSurface] : [RITTLER.textSecondary, RITTLER.surface];
  return <span className="text-[10.5px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-[2px]" style={{ color: f[0], backgroundColor: f[1] }}>{STATUS_TEXT[status]}</span>;
};

const zahlText = (n) => String(n).replace('.', ',');
const ANLAESSE = ['Pflegefreistellung', 'Behördenweg', 'Umzug', 'Hochzeit', 'Todesfall in der Familie', 'Anderer Grund'];

function Eintragen({ stand, email, onKrank }) {
  const { toast } = useToast();
  const { search } = useLocation();
  const gewuenscht = new URLSearchParams(search).get('art');
  const [art, setArt] = useState('urlaub');
  useEffect(() => { if (ART[gewuenscht]) setArt(gewuenscht); }, [gewuenscht, search]);
  const [f, setF] = useState({ von: '', bis: '', vt: '', anlass: ANLAESSE[0], ab: '', bisUhr: '' });
  const [vorgang, setVorgang] = useState(vorgangsnummer);
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState('');
  const setze = (k) => (e) => { setFehler(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  const bis = f.bis || f.von;
  const zeitraum = !!f.von && bis >= f.von;
  const tage = zeitraum ? arbeitstageZwischen(email, f.von, bis, stand.einst) : 0;
  const stunden = zeitraum && art === 'zeitausgleich'
    ? tageListe(f.von, bis).reduce((s, t) => s + (feiertag(t) ? 0 : modusFuer(email, t, stand.einst).sollMin || 0), 0) : 0;
  const rest = stand.urlaub ? Math.round((urlaubFreiFuer(stand.urlaub, f.von || stand.heute) - tage) * 100) / 100 : null;
  const weg = zeitraum ? [...new Set(stand.kalender.filter((k) => k.person_email !== email && k.von <= bis && k.bis >= f.von).map((k) => k.name))] : [];

  const absenden = async () => {
    if (art === 'krank') { onKrank(); return; }
    setSendet(true); setFehler('');
    const r = art === 'arzt'
      ? await rufe('abwesenheit', { aktion: 'arzttermin', von: f.von, ab_uhr: f.ab, bis_uhr: f.bisUhr, vorgang_id: vorgang })
      : await rufe('abwesenheit', { aktion: 'beantragen', art, von: f.von, bis, vertretung_email: f.vt, anlass: art === 'freistellung' ? f.anlass : '', vorgang_id: vorgang });
    setSendet(false);
    if (r.fehler) { setFehler(r.fehler); return; }
    toast({ description: art === 'arzt' ? 'Arzttermin eingetragen.' : 'Antrag gestellt. Du siehst hier, sobald er entschieden ist.' });
    setVorgang(vorgangsnummer());
    setF((x) => ({ ...x, von: '', bis: '', ab: '', bisUhr: '' }));
    allesNeuLaden();
  };

  const TEXT = { urlaub: 'Urlaub beantragen', zeitausgleich: 'Zeitausgleich beantragen', arzt: 'Arzttermin eintragen', krank: 'Krank melden', freistellung: 'Freistellung beantragen' };
  const bereit = art === 'krank' || (art === 'arzt' ? f.von && f.ab : zeitraum && tage > 0);
  return (
    <div className="bg-white rounded border border-border">
      <Kopf>Was brauchst du?</Kopf>
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Art">
          {[['urlaub', 'Urlaub'], ['zeitausgleich', 'Zeitausgleich'], ['arzt', 'Arzttermin'], ['krank', 'Krank'], ['freistellung', 'Andere Freistellung']].map(([k, t]) => (
            <button key={k} type="button" aria-pressed={art === k} onClick={() => { setArt(k); setFehler(''); }}
              className={`h-9 px-3 rounded border text-sm font-semibold ${art === k ? 'bg-foreground text-background border-foreground' : 'bg-white border-border hover:bg-muted'}`}>{t}</button>
          ))}
        </div>
        {art !== 'krank' && (
          <div className="grid sm:grid-cols-3 gap-3">
            {art === 'freistellung' && (
              <Feld id="ua-anlass" text="Anlass"><select id="ua-anlass" className={auswahl} value={f.anlass} onChange={setze('anlass')}>{ANLAESSE.map((a) => <option key={a}>{a}</option>)}</select></Feld>
            )}
            <Feld id="ua-von" text={art === 'arzt' ? 'Tag' : 'Erster Tag'}><Input id="ua-von" type="date" min={art === 'freistellung' ? undefined : stand.heute} value={f.von} onChange={setze('von')} /></Feld>
            {art === 'arzt' ? (
              <>
                <Feld id="ua-ab" text="Von"><Input id="ua-ab" type="time" value={f.ab} onChange={setze('ab')} /></Feld>
                <Feld id="ua-bisuhr" text="Voraussichtlich bis"><Input id="ua-bisuhr" type="time" value={f.bisUhr} onChange={setze('bisUhr')} /></Feld>
              </>
            ) : (
              <>
                <Feld id="ua-bis" text="Letzter Tag"><Input id="ua-bis" type="date" min={f.von || stand.heute} value={f.bis} onChange={setze('bis')} /></Feld>
                <Feld id="ua-vt" text="Vertretung"><select id="ua-vt" className={auswahl} value={f.vt} onChange={setze('vt')}>
                  <option value="">keine</option>
                  {stand.team.filter((m) => m.email !== email).map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                </select></Feld>
              </>
            )}
          </div>
        )}
        <div className="text-sm space-y-1 rounded p-3 bg-muted/50">
          {art === 'urlaub' && (zeitraum
            ? <p><b>{tage} {tage === 1 ? 'Urlaubstag' : 'Urlaubstage'}</b>{rest !== null && `, danach noch ${zahlText(rest)} frei`}. Freie Tage und Feiertage sind abgezogen.</p>
            : <p>Freie Tage und Feiertage werden automatisch abgezogen.</p>)}
          {art === 'zeitausgleich' && <p>{zeitraum ? <><b>{dauer(stunden)} h</b> vom Zeitkonto{stand.zeitkonto ? `, danach ${saldo(stand.zeitkonto.saldoMin - stunden)} h` : ''}.</> : 'Die Sollzeit dieser Tage geht vom Zeitkonto ab.'}</p>}
          {art === 'arzt' && <p>Am Tag selbst drückst du oben „Zum Arzt“ und danach „Zurück“. Liegt der Termin vor Arbeitsbeginn, reicht „Kommen“. Die Zeit zählt, sobald sie freigegeben ist. Einen vergessenen Arztbesuch trägst du in der Woche am jeweiligen Tag nach.</p>}
          {art === 'krank' && <p><b>Gilt ab sofort.</b> Alfons sieht die Meldung, die Kollegen sehen nur „abwesend“. Dein nächstes „Kommen“ beendet den Krankenstand von selbst.</p>}
          {art === 'freistellung' && <p>{zeitraum && <b>{tage} {tage === 1 ? 'Arbeitstag' : 'Arbeitstage'}. </b>}Belastet weder Urlaub noch Zeitkonto.</p>}
          {rest !== null && rest < 0 && art === 'urlaub' && <p style={{ color: STATUS_COLORS.attention }}>Das sind mehr Tage, als du frei hast. Alfons sieht das beim Entscheiden.</p>}
          {weg.length > 0 && art !== 'arzt' && art !== 'krank' && <p>Im selben Zeitraum weg: {weg.join(', ')}</p>}
        </div>
        {fehler && <p className="text-sm font-semibold" style={{ color: STATUS_COLORS.critical }}>{fehler}</p>}
        <Button disabled={!bereit || sendet} onClick={absenden}>{sendet ? 'Sendet…' : TEXT[art]}</Button>
      </div>
    </div>
  );
}

function MeinStand({ stand }) {
  const u = stand.urlaub; const z = stand.zeitkonto;
  const Zeile = ({ text, wert }) => <div className="flex justify-between gap-3 py-1 text-sm"><span className="text-muted-foreground">{text}</span><b className="tabular-nums">{wert}</b></div>;
  return (
    <div className="bg-white rounded border border-border">
      <Kopf>Mein Stand</Kopf>
      <div className="p-4">
        {u ? (
          <>
            <p className="text-kpi tabular-nums">{zahlText(u.frei)} Tage frei</p>
            {u.wartezeitBis && <p className="text-xs text-muted-foreground mt-1">In den ersten sechs Monaten wächst dein Urlaub Monat für Monat. Ab {tagText(u.wartezeitBis)} sind es {zahlText(u.freiVoll)} Tage.</p>}
            <div className="mt-2">
              <Zeile text="Anspruch und Rest" wert={zahlText(u.gesamt)} />
              <Zeile text="verbraucht" wert={u.genommen} />
              <Zeile text="freigegeben" wert={u.geplant} />
              <Zeile text="beantragt" wert={u.beantragt} />
            </div>
          </>
        ) : <p className="text-sm text-muted-foreground">Der Urlaubsstand erscheint, sobald Alfons die Startwerte eingetragen hat.</p>}
        {z && (
          <div className="border-t border-border mt-2 pt-2">
            <Zeile text="Zeitkonto bis gestern" wert={`${saldo(z.saldoMin)} h`} />
            {z.ungeklaert > 0 && <p className="text-xs" style={{ color: STATUS_COLORS.attention }}>{z.ungeklaert} {z.ungeklaert === 1 ? 'Tag ist' : 'Tage sind'} noch ungeklärt und nicht enthalten.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Kalender({ stand, email }) {
  const [monat, setMonat] = useState(stand.heute.slice(0, 7));
  const letzter = plusTage(`${monatPlus(monat, 1)}-01`, -1);
  const tage = tageListe(`${monat}-01`, letzter);
  const eigene = stand.eigene.filter((a) => ['offen', 'genehmigt', 'gemeldet'].includes(a.status));
  const wochenende = (t) => ['sa', 'so'].includes(wochentagKey(t));
  const knopf = 'h-8 w-8 rounded border border-border hover:bg-muted text-sm';
  return (
    <div className="bg-white rounded border border-border">
      <Kopf rechts={<span className="flex items-center gap-1.5">
        <button type="button" className={knopf} aria-label="Monat zurück" onClick={() => setMonat(monatPlus(monat, -1))}>‹</button>
        <button type="button" className={knopf} aria-label="Monat vor" onClick={() => setMonat(monatPlus(monat, 1))}>›</button>
      </span>}>Wer ist wann weg · {monatName(monat)}</Kopf>
      <div className="overflow-x-auto p-3">
        <div className="grid text-xs tabular-nums min-w-[820px]" style={{ gridTemplateColumns: `130px repeat(${tage.length}, minmax(20px, 1fr))` }}>
          <span />
          {tage.map((t) => (
            <span key={t} title={feiertag(t) || undefined} className="text-center py-1" style={{ color: wochenende(t) || feiertag(t) ? RITTLER.decorGray : RITTLER.black, fontWeight: t === stand.heute ? 800 : 400 }}>
              {Number(t.slice(8))}
            </span>
          ))}
          {stand.team.map((m) => (
            <React.Fragment key={m.email}>
              <span className="py-1.5 pr-2 truncate border-t border-border">{m.name}</span>
              {tage.map((t) => {
                const ich = m.email === email ? eigene.find((a) => a.von <= t && (a.bis || stand.heute) >= t) : null;
                const weg = ich || stand.kalender.some((k) => k.person_email === m.email && k.von <= t && k.bis >= t);
                const frei = wochenende(t) || !!feiertag(t) || (m.email === email && !istArbeitstagVon(email, t, stand.einst));
                const text = ich ? `${ART[ich.art].text}${ich.status === 'offen' ? ' (wartet auf Freigabe)' : ''}` : 'abwesend';
                return (
                  <span key={t} className="border-t border-border py-1.5 px-px flex items-center" style={{ backgroundColor: frei ? 'hsl(var(--muted) / 0.6)' : undefined }}>
                    {weg && !frei && <span className="h-3.5 w-full rounded-[2px]" title={`${m.name}: ${text}`} aria-label={`${tagText(t)} ${text}`}
                      style={{ backgroundColor: ich ? ART[ich.art].farbe : RITTLER.decorGray, opacity: ich?.status === 'offen' ? 0.4 : 1 }} />}
                  </span>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      <p className="px-4 pb-3 text-xs text-muted-foreground">Bei Kollegen siehst du nur, dass sie weg sind, nicht warum. Heller = wartet auf Freigabe.</p>
    </div>
  );
}

function Eintraege({ stand, name }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [bis, setBis] = useState({});
  if (!stand.eigene.length) return null;
  const tun = async (daten) => {
    setBusy(true);
    const r = await rufe('abwesenheit', daten);
    setBusy(false);
    if (r.fehler) toast({ variant: 'destructive', description: r.fehler });
    allesNeuLaden();
  };
  const h = stand.heute;
  return (
    <div className="bg-white rounded border border-border">
      <Kopf>Meine Einträge</Kopf>
      <div className="divide-y divide-border">
        {stand.eigene.map((a) => {
          const laeuftKrank = a.art === 'krank' && a.status === 'gemeldet' && (a.bis || '9999') >= h;
          const zurueck = a.status === 'offen' || (a.status === 'genehmigt' && a.von > h) || (a.art === 'arzt' && a.status === 'gemeldet' && a.von >= h);
          return (
            <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm">
              <div className="flex-1 min-w-[220px]">
                <p className="font-semibold">{ART[a.art].text}{a.anlass ? ` (${a.anlass})` : ''} · {zeitraumText(a)}</p>
                <p className="text-xs text-muted-foreground">
                  {[a.tage && a.art === 'urlaub' ? `${a.tage} ${a.tage === 1 ? 'Tag' : 'Tage'}` : '', a.vertretung_email ? `Vertretung ${name(a.vertretung_email)}` : '',
                    a.entschieden_von ? `entschieden von ${name(a.entschieden_von)}` : '', a.kommentar || ''].filter(Boolean).join(' · ')}
                </p>
              </div>
              {laeuftKrank && (
                <span className="flex items-center gap-1.5">
                  <Input type="date" aria-label="Letzter Tag krank" className="h-8 w-[150px]" min={a.von} value={bis[a.id] ?? a.bis ?? ''} onChange={(e) => setBis({ ...bis, [a.id]: e.target.value })} />
                  <Button size="sm" variant="outline" disabled={busy || !bis[a.id]} onClick={() => tun({ aktion: 'krank_bis', id: a.id, bis: bis[a.id] })}>Letzter Tag</Button>
                </span>
              )}
              {(a.art === 'krank' || a.art === 'freistellung') && a.status !== 'abgelehnt' && <Bestaetigung ziel="abwesenheit" eintrag={a} onGeaendert={allesNeuLaden} />}
              <Etikett status={a.status} />
              {zurueck && <button type="button" className="text-xs underline text-muted-foreground" disabled={busy} onClick={() => tun({ aktion: 'zurueckziehen', id: a.id })}>{a.art === 'arzt' ? 'löschen' : 'zurückziehen'}</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function UrlaubAbwesenheit({ email: roh }) {
  const email = String(roh || '').toLowerCase();
  const [krank, setKrank] = useState(false);
  const { data: stand, isLoading, isError, refetch } = useAbwesenheitStand(!!email);
  const namen = useMemo(() => Object.fromEntries((stand?.team || []).map((m) => [m.email, m.name])), [stand]);
  if (isLoading) return <div className="space-y-3"><Skeleton className="h-56 w-full bg-muted" /><Skeleton className="h-48 w-full bg-muted" /></div>;
  if (isError || !stand) {
    return <div className="bg-white rounded border border-border p-6 text-center space-y-2 text-sm"><p>Die Daten konnten nicht geladen werden.</p><Button size="sm" variant="outline" onClick={() => refetch()}>Erneut versuchen</Button></div>;
  }
  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-[2fr_1fr] gap-4 items-start">
        <Eintragen stand={stand} email={email} onKrank={() => setKrank(true)} />
        <MeinStand stand={stand} />
      </div>
      <Kalender stand={stand} email={email} />
      <Eintraege stand={stand} name={(m) => namen[String(m).toLowerCase()] || m} />
      {krank && <KrankDialog email={email} onClose={() => setKrank(false)} />}
    </div>
  );
}
