import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ART, rufe, tagText, zeitraumText } from '@/lib/arbeitszeit/abwesenheiten';
import { FELD_TEXT, PERSONIO, datumText, feldWert, mmttText, planText, zahlText } from '@/lib/arbeitszeit/mitarbeiterdaten';
import { saldo, wienTag } from '@/lib/arbeitszeit/wienZeit';

// Fenster „Bitte prüfe deine Daten“: zuerst in Personio nachsehen, dann bestätigen oder widersprechen.
// Erscheint nur, wenn der Inhaber die Bestätigung angefordert hat (Mitarbeiterdaten). Bis zur Frist lässt es
// sich auf den nächsten Tag verschieben, danach nicht mehr. Der Inhaber sieht dasselbe Fenster als Vorschau.

const Zeile = ({ text, wert, zusatz }) => (
  <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
    <span className="text-sm text-muted-foreground">{text}</span>
    <span className="text-sm font-semibold text-right tabular-nums">{wert}{zusatz && <span className="block text-xs font-normal text-muted-foreground">{zusatz}</span>}</span>
  </div>
);
const Schritt = ({ nr, titel, children }) => (
  <section className="rounded border border-border">
    <h3 className="px-4 py-2.5 border-b border-border text-value">{nr ? `${nr}. ` : ''}{titel}</h3>
    <div className="px-4 py-3 space-y-3">{children}</div>
  </section>
);

export function UebernahmeInhalt({ stand, vorschau = false, onFertig, onSpaeter }) {
  const [geprueft, setGeprueft] = useState(false);
  const [nein, setNein] = useState(false);
  const [text, setText] = useState('');
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState('');
  const w = stand.werte;
  const bereit = !stand.personio || geprueft;
  const bisTag = datumText(new Date(Date.parse(`${w.stand_ab}T00:00:00Z`) - 86400000).toISOString().slice(0, 10));

  const senden = async (aktion) => {
    if (vorschau) return;
    setSendet(true); setFehler('');
    const r = await rufe('mitarbeiterdaten', { aktion, fassung: stand.fassung, personio_geprueft: geprueft, text });
    setSendet(false);
    if (r.fehler) { setFehler(r.fehler); return; }
    onFertig(aktion);
  };

  return (
    <>
      <div className="space-y-1.5">
        <AlertDialogTitle>{stand.personio ? 'Bitte prüfe deine Daten' : 'Deine Daten wurden geändert'}</AlertDialogTitle>
        <AlertDialogDescription>
          {stand.personio
            ? 'Arbeitszeit und Urlaub wechseln von Personio in den Agency Manager. Mit diesen Werten startest du.'
            : 'Bitte sieh dir die Änderung an und bestätige sie.'}
          {stand.bis && ` Bitte bis ${tagText(stand.bis)} erledigen.`}
        </AlertDialogDescription>
      </div>

      {(stand.aenderung || stand.antwort) && (
        <div className="rounded border-l-4 border-status-info bg-status-info-surface p-3 text-sm space-y-1">
          {stand.einspruch_text && <p>Du hast geschrieben: „{stand.einspruch_text}“</p>}
          {stand.antwort && <p><b>Antwort von Alfons:</b> {stand.antwort}</p>}
          {stand.aenderung && (
            <>
              <p><b>Geändert:</b> {stand.aenderung.grund}</p>
              {(stand.aenderung.felder || []).map((f) => (
                <p key={f.feld} className="tabular-nums">{FELD_TEXT[f.feld]}: {feldWert(f.feld, f.vorher)} → <b>{feldWert(f.feld, f.nachher)}</b>{f.ab && f.ab !== w.stand_ab ? ` ab ${datumText(f.ab)}` : ''}</p>
              ))}
            </>
          )}
        </div>
      )}

      {stand.personio && (
        <Schritt nr={1} titel="Zuerst in Personio nachsehen">
          <ul className="list-disc pl-5 text-sm space-y-1">
            <li>Sind alle deine Arbeitszeiten bis {bisTag} eingetragen?</li>
            <li>Sind Urlaub, Zeitausgleich, Krankenstand und Arztbesuche vollständig?</li>
            <li>Stimmen dort Resturlaub und Überstunden?</li>
          </ul>
          <p className="text-sm">Fehlt etwas, trag es zuerst in Personio nach und melde es danach hier über „Stimmt nicht“.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button asChild variant="outline"><a href={PERSONIO} target="_blank" rel="noreferrer">Personio öffnen <ExternalLink /></a></Button>
            <span className="flex items-center gap-2">
              <Checkbox id="personio-geprueft" checked={geprueft} onCheckedChange={(v) => { setGeprueft(v === true); setFehler(''); }} />
              <Label htmlFor="personio-geprueft">Ich habe in Personio nachgesehen</Label>
            </span>
          </div>
        </Schritt>
      )}

      <Schritt nr={stand.personio ? 2 : null} titel={`Deine Werte am ${datumText(w.stand_ab)}`}>
        <div className="divide-y divide-border -my-2">
          <Zeile text="Eintritt" wert={datumText(w.eintritt)} />
          <Zeile text="Wochenstunden" wert={planText(w.wochenplan)} />
          <Zeile text="Urlaub offen" wert={`${zahlText(stand.urlaub?.frei)} Tage`}
            zusatz={stand.urlaub?.wartezeitBis ? `wächst monatlich, ab ${datumText(stand.urlaub.wartezeitBis)} sind es ${zahlText(stand.urlaub.voll)} Tage` : null} />
          <Zeile text="Urlaub je Jahr" wert={`${zahlText(w.urlaub_anspruch)} Tage`} zusatz={`neuer Anspruch jeweils am ${mmttText(w.urlaubsjahr_beginn)}`} />
          <Zeile text="Zeitkonto" wert={`${saldo(w.zeitkonto_start_min)} h`} zusatz={w.zeitkonto_start_min < 0 ? 'Minusstunden' : w.zeitkonto_start_min > 0 ? 'Plusstunden' : null} />
        </div>
        {stand.hinweis && <p className="rounded bg-muted p-3 text-sm whitespace-pre-line"><b>Zum Vergleich mit Personio:</b> {stand.hinweis}</p>}
        {stand.geplant.length > 0 && (
          <div className="text-sm">
            <p className="font-semibold">Schon geplant, oben noch nicht abgezogen</p>
            {stand.geplant.map((a) => (
              <p key={`${a.art}${a.von}`}>{ART[a.art]?.text || a.art}: {zeitraumText(a)}{a.bis.slice(0, 4)}, {a.tage} {a.tage === 1 ? 'Arbeitstag' : 'Arbeitstage'}{a.status === 'offen' ? ', noch nicht freigegeben' : ''}</p>
            ))}
          </div>
        )}
      </Schritt>

      {nein && (
        <div>
          <Label htmlFor="uebernahme-text">Was stimmt nicht? Schreib den richtigen Wert dazu.</Label>
          <Textarea id="uebernahme-text" autoFocus className="mt-1.5" rows={3} value={text} onChange={(e) => { setText(e.target.value); setFehler(''); }} placeholder="z. B. Am 26.11. habe ich 7:30 h gearbeitet, das fehlt im Zeitkonto." />
        </div>
      )}
      {fehler && <p className="text-sm font-semibold text-status-critical" role="alert">{fehler}</p>}
      {vorschau && <p className="text-sm text-muted-foreground">Vorschau: Die Knöpfe senden hier nichts.</p>}

      <div className="flex flex-wrap items-center gap-2">
        {(vorschau || !stand.frist_vorbei || fehler) && <Button variant="ghost" onClick={onSpaeter}>{vorschau ? 'Vorschau schließen' : 'Später'}</Button>}
        <span className="flex flex-wrap gap-2 ml-auto">
          {nein ? (
            <>
              <Button variant="outline" onClick={() => { setNein(false); setFehler(''); }}>Zurück</Button>
              <Button disabled={!bereit || sendet || text.trim().length < 5} onClick={() => senden('widersprechen')}>{sendet ? 'Sendet…' : 'An Alfons senden'}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={!bereit || sendet} title={bereit ? undefined : 'Zuerst in Personio nachsehen'} onClick={() => setNein(true)}>Stimmt nicht</Button>
              <Button disabled={!bereit || sendet} title={bereit ? undefined : 'Zuerst in Personio nachsehen'} onClick={() => senden('bestaetigen')}>{sendet ? 'Sendet…' : 'Stimmt, bestätigen'}</Button>
            </>
          )}
        </span>
      </div>
    </>
  );
}

export function UebernahmeRahmen({ children }) {
  return (
    <AlertDialog open>
      <AlertDialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">{children}</AlertDialogContent>
    </AlertDialog>
  );
}

// Eine kleine Abfrage des eigenen Datensatzes beim Öffnen; erst wenn etwas angefordert ist, wird der Server gefragt.
export default function UebernahmeFenster({ onOffen }) {
  const { user } = useAuth();
  const email = String(user?.email || '').toLowerCase();
  const qc = useQueryClient();
  const [spaeterAm, setSpaeterAm] = useState('');
  const { data: angefordert = false } = useQuery({
    queryKey: ['uebernahmeAngefordert', email],
    enabled: !!email,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
    queryFn: async () => (await base44.entities.Arbeitszeitkonto.filter({ person_email: email, bestaetigung: 'angefordert' }, '-stand_ab', 1)).length > 0,
  });
  const { data: stand } = useQuery({
    queryKey: ['uebernahmeStand', email],
    enabled: angefordert,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const res = await base44.functions.invoke('mitarbeiterdaten', { aktion: 'stand' });
      if (res?.data?.fehler) throw new Error(res.data.fehler);
      return res?.data?.stand || null;
    },
  });
  const offen = angefordert && stand?.status === 'angefordert' && spaeterAm !== wienTag();
  useEffect(() => { onOffen?.(offen); }, [offen, onOffen]);
  if (!offen) return null;
  const fertig = () => {
    qc.setQueryData(['uebernahmeAngefordert', email], false);
    qc.removeQueries({ queryKey: ['uebernahmeStand', email] });
  };
  return (
    <UebernahmeRahmen>
      <UebernahmeInhalt key={stand.fassung} stand={stand} onFertig={fertig} onSpaeter={() => setSpaeterAm(wienTag())} />
    </UebernahmeRahmen>
  );
}
