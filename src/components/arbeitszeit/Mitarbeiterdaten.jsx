import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import StatusEtikett from '@/components/shared/StatusEtikett';
import { allesNeuLaden, rufe, tagText } from '@/lib/arbeitszeit/abwesenheiten';
import { DATEN_KEY, FELD_TEXT, TAGE, datumText, feldWert, minutenAus, mmttAus, mmttText, planText, zahlAus, zahlText } from '@/lib/arbeitszeit/mitarbeiterdaten';
import { WOCHENTAG, dauer, saldo, wienTag } from '@/lib/arbeitszeit/wienZeit';
import { plusTage } from '@/lib/arbeitszeit/arbeitszeitKern.js';
import { UebernahmeInhalt, UebernahmeRahmen } from './UebernahmeFenster';

// Mitarbeiterdaten — nur für den Inhaber: Stammdaten, Urlaubsstand, Zeitkonto und Wochenstunden je Person
// korrigieren, die Bestätigung anfordern und Widersprüche beantworten. Jede Änderung steht im Verlauf.

const STATUS = {
  nicht_angefordert: ['neutral', 'nicht angefordert'],
  angefordert: ['attention', 'wartet auf Bestätigung'],
  bestaetigt: ['done', 'bestätigt'],
  einspruch: ['critical', 'widersprochen'],
};
const zeitpunkt = (iso) => (iso ? new Date(iso).toLocaleString('de-AT', { timeZone: 'Europe/Vienna', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const VERLAUF = {
  angelegt: 'Angelegt', geaendert: 'Geändert', angefordert: 'Bestätigung angefordert', frist: 'Frist geändert', zurueckgenommen: 'Anforderung zurückgenommen',
  bestaetigt: 'Bestätigt', einspruch: 'Widersprochen', antwort: 'Geantwortet',
};

const Feld = ({ id, text, hinweis, children }) => (
  <div><Label htmlFor={id}>{text}</Label><div className="mt-1.5">{children}</div>{hinweis && <p className="mt-1 text-xs text-muted-foreground">{hinweis}</p>}</div>
);

function Verlauf({ eintraege, name }) {
  if (!eintraege?.length) return <p className="text-sm text-muted-foreground">Noch keine Änderung seit der Übernahme.</p>;
  return (
    <ol className="divide-y divide-border">
      {[...eintraege].reverse().map((v, i) => (
        <li key={`${v.am}${i}`} className="py-2 text-sm">
          <p><b>{VERLAUF[v.art] || v.art}</b> <span className="text-muted-foreground">· {zeitpunkt(v.am)} · {name(v.von)}</span></p>
          {(v.felder || []).map((f) => <p key={f.feld} className="tabular-nums">{FELD_TEXT[f.feld]}: {feldWert(f.feld, f.vorher)} → {feldWert(f.feld, f.nachher)}{f.ab ? ` (ab ${datumText(f.ab)})` : ''}</p>)}
          {v.grund && <p className="text-muted-foreground">Grund: {v.grund}</p>}
          {v.text && <p className="text-muted-foreground">„{v.text}“</p>}
          {v.bis && <p className="text-muted-foreground">bis {datumText(v.bis)}</p>}
          {v.personio_geprueft && <p className="text-muted-foreground">Hat angegeben, in Personio nachgesehen zu haben.</p>}
        </li>
      ))}
    </ol>
  );
}

function Bearbeiten({ p, name, onFertig }) {
  const k = p.konto;
  const [f, setF] = useState(() => ({
    eintritt: k?.eintritt || '', probezeit_bis: k?.probezeit_bis || '', position: k?.position || '', beschaeftigungsart: k?.beschaeftigungsart || 'Festanstellung',
    stand_ab: k?.stand_ab || wienTag(), urlaub_rest: k ? zahlText(k.urlaub_rest) : '', urlaub_anspruch: k ? zahlText(k.urlaub_anspruch) : '25',
    beginn: k?.urlaubsjahr_beginn ? mmttText(k.urlaubsjahr_beginn) : '', zeit: dauer(k?.zeitkonto_start_min || 0),
    plan: Object.fromEntries(TAGE.map((t) => [t, p.wochenplan[t] ? dauer(p.wochenplan[t]) : ''])),
    plan_ab: k?.stand_ab || wienTag(), grund: '', hinweis: k?.hinweis || '', antwort: '',
  }));
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const [vorschau, setVorschau] = useState(false);
  const setze = (n) => (e) => { setFehler(''); setF((x) => ({ ...x, [n]: e.target.value })); };
  const feld = (n, extra = {}) => <Input id={`md-${n}`} value={f[n]} onChange={setze(n)} {...extra} />;
  const plan = Object.fromEntries(TAGE.map((t) => [t, minutenAus(f.plan[t])]));
  const planLesbar = TAGE.every((t) => plan[t] !== null && plan[t] >= 0);
  const status = k?.bestaetigung || 'nicht_angefordert';

  const speichern = async () => {
    const urlaubsjahr = f.beginn.trim() ? mmttAus(f.beginn) : (f.eintritt ? f.eintritt.slice(5) : null);
    const werte = {
      eintritt: f.eintritt, probezeit_bis: f.probezeit_bis || null, position: f.position.trim() || null, beschaeftigungsart: f.beschaeftigungsart.trim() || null,
      stand_ab: f.stand_ab, urlaub_rest: zahlAus(f.urlaub_rest), urlaub_anspruch: zahlAus(f.urlaub_anspruch), urlaubsjahr_beginn: urlaubsjahr,
      zeitkonto_start_min: minutenAus(f.zeit), wochenplan: plan,
    };
    setBusy(true); setFehler('');
    const r = await rufe('mitarbeiterdaten', { aktion: 'speichern', person_email: p.email, fassung: k?.fassung || 1, werte, plan_ab: f.plan_ab, grund: f.grund, hinweis: f.hinweis, antwort: f.antwort });
    setBusy(false);
    if (r.fehler) { setFehler(r.fehler); return; }
    toast.success(r.neuAngefordert ? `${p.name} gespeichert. Die Person bestätigt neu.` : `${p.name} gespeichert.`);
    onFertig();
  };
  const zuruecknehmen = async () => {
    setBusy(true);
    const r = await rufe('mitarbeiterdaten', { aktion: 'anforderung_zurueck', person_email: p.email });
    setBusy(false);
    if (r.fehler) setFehler(r.fehler); else { toast.success('Anforderung zurückgenommen.'); onFertig(); }
  };

  return (
    <div className="space-y-5 mt-4">
      {status === 'einspruch' && (
        <div className="rounded border-l-4 border-status-critical bg-status-critical-surface p-3 space-y-3">
          <p className="text-sm"><b>Widerspruch vom {zeitpunkt(k.einspruch_am)}:</b> „{k.einspruch_text}“</p>
          <Feld id="md-antwort" text="Deine Antwort" hinweis="Nötig, wenn du nichts änderst. Danach bestätigt die Person neu."><Textarea id="md-antwort" rows={2} className="bg-white" value={f.antwort} onChange={setze('antwort')} /></Feld>
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <Feld id="md-eintritt" text="Eintritt">{feld('eintritt', { type: 'date' })}</Feld>
        <Feld id="md-probezeit_bis" text="Probezeit bis">{feld('probezeit_bis', { type: 'date' })}</Feld>
        <Feld id="md-position" text="Position">{feld('position')}</Feld>
        <Feld id="md-beschaeftigungsart" text="Beschäftigung">{feld('beschaeftigungsart')}</Feld>
      </div>
      <div className="border-t border-border pt-4 space-y-3">
        <div className="grid grid-cols-5 gap-2">
          {TAGE.map((t) => (
            <Feld key={t} id={`md-plan-${t}`} text={WOCHENTAG[t]}>
              <Input id={`md-plan-${t}`} placeholder="frei" className="tabular-nums" value={f.plan[t]} onChange={(e) => { setFehler(''); setF((x) => ({ ...x, plan: { ...x.plan, [t]: e.target.value } })); }} />
            </Feld>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4 items-end">
          <Feld id="md-plan_ab" text="Diese Stunden gelten ab">{feld('plan_ab', { type: 'date' })}</Feld>
          <p className="text-sm pb-2">{planLesbar ? planText(plan) : 'Stunden als 8:00 oder 7,5'}</p>
        </div>
      </div>
      <div className="border-t border-border pt-4 grid grid-cols-2 gap-x-4 gap-y-3.5">
        <Feld id="md-stand_ab" text="Stand ab">{feld('stand_ab', { type: 'date' })}</Feld>
        <Feld id="md-zeit" text="Zeitkonto" hinweis="Als 12:30 oder -3:15">{feld('zeit', { className: 'tabular-nums' })}</Feld>
        <Feld id="md-urlaub_rest" text="Urlaub offen (Tage)" hinweis="Immer vom vollen Jahresanspruch. In den ersten sechs Monaten gibt das Tool nur den Teil je Monat frei.">{feld('urlaub_rest', { inputMode: 'decimal' })}</Feld>
        <Feld id="md-urlaub_anspruch" text="Urlaub je Jahr (Tage)">{feld('urlaub_anspruch', { inputMode: 'decimal' })}</Feld>
        <Feld id="md-beginn" text="Urlaubsjahr ab" hinweis="TT.MM., leer = Tag des Eintritts">{feld('beginn')}</Feld>
      </div>
      <div className="border-t border-border pt-4 space-y-3.5">
        <Feld id="md-hinweis" text="Erklärung für die Person" hinweis="Steht im Fenster, z. B. warum ein Wert von Personio abweicht."><Textarea id="md-hinweis" rows={3} value={f.hinweis} onChange={setze('hinweis')} /></Feld>
        {k && <Feld id="md-grund" text="Grund der Änderung" hinweis="Nötig, sobald du einen Wert änderst. Die Person sieht ihn.">{feld('grund')}</Feld>}
      </div>
      {fehler && <p className="text-sm font-semibold text-status-critical" role="alert">{fehler}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={speichern}>{busy ? 'Speichert…' : 'Speichern'}</Button>
        {p.stand && <Button variant="outline" onClick={() => setVorschau(true)}>So sieht es {p.name.split(' ')[0]}</Button>}
        {status === 'angefordert' && <Button variant="ghost" disabled={busy} onClick={zuruecknehmen}>Anforderung zurücknehmen</Button>}
      </div>
      {k && <div className="border-t border-border pt-4"><h3 className="text-value mb-1">Verlauf</h3><Verlauf eintraege={k.verlauf} name={name} /></div>}
      {vorschau && <UebernahmeRahmen><UebernahmeInhalt stand={p.stand} vorschau onSpaeter={() => setVorschau(false)} /></UebernahmeRahmen>}
    </div>
  );
}

function Anfordern({ personen, heute, onFertig }) {
  const [bis, setBis] = useState(plusTage(heute, 7));
  const [frage, setFrage] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!personen.length) return null;
  const los = async () => {
    setBusy(true);
    const r = await rufe('mitarbeiterdaten', { aktion: 'anfordern', emails: personen.map((p) => p.email), bis });
    setBusy(false); setFrage(false);
    if (r.fehler) toast.error(r.fehler); else { toast.success(`Bestätigung von ${r.anzahl} ${r.anzahl === 1 ? 'Person' : 'Personen'} angefordert.`); onFertig(); }
  };
  return (
    <div className="px-2.5 py-3 border-b border-border space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Label htmlFor="md-frist">Bestätigen bis</Label>
        <Input id="md-frist" type="date" className="h-9 w-[160px]" min={heute} value={bis} onChange={(e) => setBis(e.target.value)} />
        {!frage && <Button onClick={() => setFrage(true)} disabled={!bis}>Bestätigung anfordern ({personen.length})</Button>}
      </div>
      {frage && (
        <div className="rounded border-l-4 border-status-attention bg-status-attention-surface p-3 text-sm space-y-2">
          <p>{personen.map((p) => p.name).join(', ')}: Beim nächsten Öffnen des Agency Managers erscheint das Fenster. Bis {tagText(bis)} lässt es sich auf den nächsten Tag verschieben, danach nicht mehr. Voraussetzung ist, dass du die neue Version veröffentlicht hast.</p>
          <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={los}>{busy ? 'Fordert an…' : 'Jetzt anfordern'}</Button><Button size="sm" variant="outline" onClick={() => setFrage(false)}>Abbrechen</Button></div>
        </div>
      )}
    </div>
  );
}

export default function Mitarbeiterdaten({ person }) {
  const qc = useQueryClient();
  const [offen, setOffen] = useState(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: DATEN_KEY,
    queryFn: async () => {
      const res = await base44.functions.invoke('mitarbeiterdaten', { aktion: 'liste' });
      if (res?.data?.fehler) throw new Error(res.data.fehler);
      return res?.data;
    },
  });
  useEffect(() => { if (person) setOffen(person); }, [person]);
  const namen = useMemo(() => Object.fromEntries((data?.personen || []).map((p) => [p.email, p.name])), [data]);
  if (isLoading) return <Skeleton className="h-72 w-full bg-muted" />;
  if (isError || !data) return <div className="bg-white rounded border border-border p-6 text-center space-y-2 text-sm"><p>Die Mitarbeiterdaten konnten nicht geladen werden.</p><Button size="sm" variant="outline" onClick={() => refetch()}>Erneut versuchen</Button></div>;

  const aktive = data.personen.filter((p) => !p.ehemalig);
  const ehemalige = data.personen.filter((p) => p.ehemalig);
  const st = (p) => p.konto?.bestaetigung || 'nicht_angefordert';
  const bestaetigt = aktive.filter((p) => st(p) === 'bestaetigt').length;
  const auf = data.personen.find((p) => p.email === offen) || null;
  const fertig = async () => { setOffen(null); await qc.invalidateQueries({ queryKey: DATEN_KEY }); allesNeuLaden(); };
  const zeile = (p) => (
    <tr key={p.email} className="group border-t border-border align-top cursor-pointer hover:bg-[#fafafa]" onClick={() => setOffen(p.email)}>
      <td className="px-2.5 py-3 text-sm">
        <p className="font-semibold whitespace-nowrap">{p.name}</p>
        {p.konto?.position && <p className="text-xs text-muted-foreground max-w-[160px] truncate" title={p.konto.position}>{p.konto.position}</p>}
        {!p.ehemalig && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {p.konto ? <StatusEtikett ton={STATUS[st(p)][0]}>{STATUS[st(p)][1]}</StatusEtikett> : <StatusEtikett ton="attention">Daten fehlen</StatusEtikett>}
            {st(p) === 'angefordert' && <span className="text-xs text-muted-foreground">bis {tagText(p.konto.bestaetigen_bis)}</span>}
            {st(p) === 'bestaetigt' && <span className="text-xs text-muted-foreground">{zeitpunkt(p.konto.bestaetigt_am)}</span>}
          </p>
        )}
        {st(p) === 'einspruch' && <p className="text-xs text-status-critical mt-1 max-w-[320px]">„{p.konto.einspruch_text}“</p>}
      </td>
      <td className="px-2.5 py-3 text-sm tabular-nums whitespace-nowrap">{datumText(p.konto?.eintritt)}</td>
      <td className="px-2.5 py-3 text-sm tabular-nums">{p.ehemalig ? '—' : planText(p.wochenplan).split(' · ').map((t, i) => <span key={t} className={i ? 'block text-xs text-muted-foreground' : 'block whitespace-nowrap'}>{t}</span>)}</td>
      <td className="px-2.5 py-3 text-sm tabular-nums whitespace-nowrap">{p.stand ? zahlText(p.stand.urlaub?.frei) : '—'}{p.stand?.urlaub?.wartezeitBis && <span className="block text-xs text-muted-foreground">ab {tagText(p.stand.urlaub.wartezeitBis)} {zahlText(p.stand.urlaub.voll)}</span>}</td>
      <td className="px-2.5 py-3 text-sm tabular-nums whitespace-nowrap">{p.konto ? saldo(p.konto.zeitkonto_start_min) : '—'}</td>
      <td className="px-2.5 py-3 text-right sticky right-0 bg-white group-hover:bg-[#fafafa]"><Button size="sm" variant="outline" aria-label={`${p.name} bearbeiten`} onClick={(e) => { e.stopPropagation(); setOffen(p.email); }}>{p.konto ? 'Bearbeiten' : 'Eintragen'}</Button></td>
    </tr>
  );
  const tabelle = (personen) => (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr className="text-left text-label uppercase text-muted-foreground">{['Person', 'Eintritt', 'Wochenstunden', 'Urlaub offen', 'Zeitkonto', ''].map((t) => <th key={t} className="px-2.5 py-2 font-medium whitespace-nowrap">{t}</th>)}</tr></thead>
        <tbody>{personen.map(zeile)}</tbody>
      </table>
    </div>
  );
  return (
    <div className="space-y-4">
      <section className="bg-white rounded border border-border">
        <div className="px-2.5 py-3 border-b border-border">
          <h2 className="text-value">Stammdaten, Urlaub und Zeitkonto</h2>
          <p className="text-meta text-muted-foreground">Zum Ändern eine Person anklicken.</p>
          <p className="text-meta text-muted-foreground">Startwerte aus Personio. {bestaetigt} von {aktive.length} bestätigt. Jede Änderung wird protokolliert. Nach der ersten Anforderung bestätigt die Person jede Änderung neu.</p>
        </div>
        <Anfordern personen={aktive.filter((p) => p.konto && st(p) === 'nicht_angefordert')} heute={data.heute} onFertig={fertig} />
        {tabelle(aktive)}
      </section>
      {ehemalige.length > 0 && (
        <details className="bg-white rounded border border-border">
          <summary className="px-2.5 py-3 text-sm cursor-pointer">Ehemalige ({ehemalige.length})</summary>
          {tabelle(ehemalige)}
        </details>
      )}
      <Sheet open={!!auf} onOpenChange={(o) => !o && setOffen(null)}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          {auf && (
            <>
              <SheetHeader><SheetTitle>{auf.name}</SheetTitle><SheetDescription>Stammdaten, Urlaubsstand, Zeitkonto und Wochenstunden</SheetDescription></SheetHeader>
              <Bearbeiten key={`${auf.email}${auf.konto?.fassung}${auf.konto?.bestaetigung}`} p={auf} name={(m) => namen[m] || (String(m).startsWith('a.rittler') ? 'Alfons' : m)} onFertig={fertig} />
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
