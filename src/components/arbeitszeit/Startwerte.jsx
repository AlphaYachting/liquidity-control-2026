import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { isoVon } from '@/lib/arbeitszeit/kalender';
import { leseEinstellungen, modusFuer, plusTage } from '../../../base44/shared/arbeitszeitKern.js';

// Startwerte je Person: Urlaub und Zeitkonto zu einem Stichtag. Nur der Inhaber (Seite und RLS).
// Der laufende Stand wird daraus immer gerechnet, nie gespeichert.
const KEY = ['arbeitszeitkonten'];
const text = (min) => { const m = Math.abs(Number(min) || 0); return `${min < 0 ? '-' : ''}${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
// „12:30“, „-3:15“ oder „12,5“ → Minuten; null = nicht lesbar
export function minutenAus(eingabe) {
  const v = String(eingabe || '').trim().replace('−', '-');
  if (!v) return 0;
  const m = v.match(/^([+-]?)(\d{1,4}):([0-5]\d)$/);
  if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  const z = Number(v.replace(',', '.'));
  return Number.isFinite(z) ? Math.round(z * 60) : null;
}
const zahl = (v) => { const z = Number(String(v).replace(',', '.')); return String(v).trim() !== '' && Number.isFinite(z) ? z : null; };

// Sollstunden je Woche laut Arbeitszeitmodell zum Stichtag, z. B. „40 h · 5 Tage“
export function wochenText(email, ab, einst) {
  const start = new Date(`${ab}T00:00:00Z`).getUTCDay();
  const montag = plusTage(ab, start === 0 ? 1 : (8 - start) % 7);
  const soll = Array.from({ length: 7 }, (_, i) => modusFuer(email, plusTage(montag, i), einst)).filter((x) => x.stempelt && x.sollMin > 0).map((x) => x.sollMin);
  if (!soll.length) return 'kein Soll';
  return `${String(Math.round(soll.reduce((a, b) => a + b, 0) / 6) / 10).replace('.', ',')} h · ${soll.length} Tage`;
}

function Person({ m, konto, einst, onGespeichert }) {
  const { toast } = useToast();
  const leer = { stand_ab: isoVon(new Date()), urlaub_rest: '', urlaub_anspruch: '', beginn: '01.01.', zeit: '0:00', eintritt: '' };
  const [f, setF] = useState(leer);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (konto) {
      setF({
        stand_ab: konto.stand_ab, urlaub_rest: String(konto.urlaub_rest ?? '').replace('.', ','), urlaub_anspruch: String(konto.urlaub_anspruch ?? ''),
        beginn: (konto.urlaubsjahr_beginn || '01-01').split('-').reverse().map((x) => `${x}.`).join(''), zeit: text(konto.zeitkonto_start_min), eintritt: konto.eintritt || '',
      });
    }
  }, [konto]);
  const setze = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const speichern = async () => {
    const tm = f.beginn.trim().match(/^(\d{1,2})\.(\d{1,2})\.?$/);
    const min = minutenAus(f.zeit); const rest = zahl(f.urlaub_rest); const anspruch = zahl(f.urlaub_anspruch);
    const mm = tm ? `${tm[2].padStart(2, '0')}-${tm[1].padStart(2, '0')}` : null;
    if (!f.stand_ab || rest === null || anspruch === null || !mm || Number.isNaN(Date.parse(`2027-${mm}`)) || min === null) {
      toast({ variant: 'destructive', description: `${m.name}: bitte alle Felder ausfüllen (Urlaubsjahr als TT.MM., Zeitkonto als 12:30 oder -3:15).` });
      return;
    }
    setBusy(true);
    try {
      const daten = { person_email: String(m.email).toLowerCase(), stand_ab: f.stand_ab, urlaub_rest: rest, urlaub_anspruch: anspruch, urlaubsjahr_beginn: mm, zeitkonto_start_min: min, eintritt: f.eintritt || null };
      if (konto) await base44.entities.Arbeitszeitkonto.update(konto.id, daten); else await base44.entities.Arbeitszeitkonto.create(daten);
      toast({ description: `${m.name} gespeichert.` });
      await onGespeichert();
    } catch (e) {
      toast({ variant: 'destructive', description: `Nicht gespeichert: ${e?.message || e}` });
    }
    setBusy(false);
  };
  const feld = (k, breite, label, extra = {}) => <td className="px-2 py-1.5"><Input aria-label={`${label} ${m.name}`} className={`h-8 ${breite}`} value={f[k]} onChange={setze(k)} {...extra} /></td>;
  return (
    <tr className="border-t border-border">
      <td className="px-3 py-1.5 text-sm font-semibold whitespace-nowrap">{m.name}
        {(konto?.position || konto?.beschaeftigungsart) && <p className="text-xs font-normal text-muted-foreground max-w-[220px] truncate">{[konto.position, konto.beschaeftigungsart].filter(Boolean).join(' · ')}</p>}
      </td>
      {feld('eintritt', 'w-[150px]', 'Eintritt', { type: 'date' })}
      <td className="px-3 py-1.5 text-sm whitespace-nowrap tabular-nums">{wochenText(String(m.email).toLowerCase(), f.stand_ab || isoVon(new Date()), einst)}</td>
      {feld('stand_ab', 'w-[150px]', 'Stand ab', { type: 'date' })}
      {feld('urlaub_rest', 'w-[80px]', 'Urlaub offen', { inputMode: 'decimal' })}
      {feld('urlaub_anspruch', 'w-[80px]', 'Urlaub je Jahr', { inputMode: 'decimal' })}
      {feld('beginn', 'w-[80px]', 'Urlaubsjahr ab')}
      {feld('zeit', 'w-[90px]', 'Zeitkonto')}
      <td className="px-2 py-1.5"><Button size="sm" variant="outline" disabled={busy} onClick={speichern}>{konto ? 'Ändern' : 'Speichern'}</Button></td>
    </tr>
  );
}

export default function Startwerte() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const [team, konten, modell] = await Promise.all([
        base44.entities.TeamMember.filter({ active: { $ne: false } }, 'name', 200),
        base44.entities.Arbeitszeitkonto.list('-stand_ab', 200),
        base44.entities.Setting.filter({ key: 'arbeitszeit_modell' }, '-updated_date', 1),
      ]);
      return { team, konten, einst: leseEinstellungen(modell) };
    },
  });
  if (isLoading) return null;
  if (isError || !data) return <p className="text-sm">Die Startwerte konnten nicht geladen werden.</p>;
  return (
    <section className="bg-white rounded border border-border">
      <div className="px-3 py-2.5 border-b border-border">
        <h2 className="text-section uppercase">Stammdaten und Startwerte</h2>
        <p className="text-xs text-muted-foreground mt-1">„Urlaub offen“ ist der Stand am Stichtag in Arbeitstagen, immer mit dem vollen Jahresanspruch. Ab dann rechnet das Tool selbst weiter. In den ersten sechs Monaten nach dem Eintritt gibt es davon nur den Teil je vollem Monat frei.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr className="text-left text-label text-muted-foreground">{['Person', 'Eintritt', 'Wochenstunden', 'Stand ab', 'Urlaub offen', 'Urlaub je Jahr', 'Urlaubsjahr ab', 'Zeitkonto (h)', ''].map((t) => <th key={t} className="px-3 py-1.5">{t}</th>)}</tr></thead>
          <tbody>{data.team.map((m) => (
            <Person key={m.id} m={m} einst={data.einst} konto={data.konten.find((k) => k.person_email === String(m.email).toLowerCase()) || null} onGespeichert={() => qc.invalidateQueries({ queryKey: KEY })} />
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
