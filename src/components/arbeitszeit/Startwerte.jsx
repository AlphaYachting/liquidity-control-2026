import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { isoVon } from '@/lib/arbeitszeit/kalender';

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

function Person({ m, konto, onGespeichert }) {
  const { toast } = useToast();
  const leer = { stand_ab: isoVon(new Date()), urlaub_rest: '', urlaub_anspruch: '', beginn: '01.01.', zeit: '0:00' };
  const [f, setF] = useState(leer);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (konto) {
      setF({
        stand_ab: konto.stand_ab, urlaub_rest: String(konto.urlaub_rest ?? ''), urlaub_anspruch: String(konto.urlaub_anspruch ?? ''),
        beginn: (konto.urlaubsjahr_beginn || '01-01').split('-').reverse().map((x) => `${x}.`).join(''), zeit: text(konto.zeitkonto_start_min),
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
      const daten = { person_email: String(m.email).toLowerCase(), stand_ab: f.stand_ab, urlaub_rest: rest, urlaub_anspruch: anspruch, urlaubsjahr_beginn: mm, zeitkonto_start_min: min };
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
      <td className="px-3 py-1.5 text-sm font-semibold whitespace-nowrap">{m.name}</td>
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
      const [team, konten] = await Promise.all([
        base44.entities.TeamMember.filter({ active: { $ne: false } }, 'name', 200),
        base44.entities.Arbeitszeitkonto.list('-stand_ab', 200),
      ]);
      return { team, konten };
    },
  });
  if (isLoading) return null;
  if (isError || !data) return <p className="text-sm">Die Startwerte konnten nicht geladen werden.</p>;
  return (
    <section className="bg-white rounded border border-border">
      <div className="px-3 py-2.5 border-b border-border">
        <h2 className="text-section uppercase">Startwerte für Urlaub und Zeitkonto</h2>
        <p className="text-xs text-muted-foreground mt-1">„Urlaub offen“ ist der Stand am Stichtag in Arbeitstagen, inklusive laufendem Anspruch. Ab dann rechnet das Tool selbst weiter.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr className="text-left text-label text-muted-foreground">{['Person', 'Stand ab', 'Urlaub offen', 'Urlaub je Jahr', 'Urlaubsjahr ab', 'Zeitkonto (h)', ''].map((t) => <th key={t} className="px-3 py-1.5">{t}</th>)}</tr></thead>
          <tbody>{data.team.map((m) => (
            <Person key={m.id} m={m} konto={data.konten.find((k) => k.person_email === String(m.email).toLowerCase()) || null} onGespeichert={() => qc.invalidateQueries({ queryKey: KEY })} />
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
