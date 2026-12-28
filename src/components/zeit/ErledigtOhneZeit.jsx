import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { RITTLER, STATUS_COLORS } from '@/components/sprint/sprintConfig';
import { ohneArchiv } from '@/lib/sprint/aktivFilter';
import { zugewiesenAnFilter, zustaendigeVon } from '@/lib/sprint/zustaendige';
import { bucheZeit } from '@/lib/sprint/useTimer';
import { findeLuecke } from '@/lib/zeit/luecke';
import { plusTage } from '@/lib/arbeitszeit/kalender';

const SCHNELL = [15, 30, 60];
const ortszeit = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toISOString(); };

// Vor dem Tagesabschluss (28.12.2026): an diesem Tag erledigte eigene Aufgaben ohne jede Zeit.
// Ersetzt praktisch die Vorschläge vom nächsten Morgen — da war der Tag meist schon abgeschlossen.
// Gibt es am selben Tag eine Buchung auf das Projekt, fragt die App nicht nach.
export default function ErledigtOhneZeit({ email, tag, eintraege, tagesEintraege, beginnMinute, projektLabel, pruefen, onSaved }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState('');
  const [fehler, setFehler] = useState('');
  const key = ['erledigtOhneZeit', email, tag];
  const { data = [] } = useQuery({
    queryKey: key,
    enabled: !!email,
    queryFn: () => base44.entities.Ticket.filter(ohneArchiv({
      ...zugewiesenAnFilter(email),
      status: 'erledigt',
      last_status_change: { $gte: ortszeit(tag), $lt: ortszeit(plusTage(tag, 1)) },
    }), '-last_status_change', 100),
  });

  const mitZeit = new Set(eintraege.map((e) => e.ticket_id).filter(Boolean));
  const projekteHeute = new Set(tagesEintraege.map((e) => e.project_id));
  const offen = data.filter((t) => t.project_id && !t.ohne_zeit_grund && zustaendigeVon(t).length === 1
    && !mitZeit.has(t.id) && !projekteHeute.has(t.project_id));
  if (!offen.length) return null;

  const fertig = () => { qc.invalidateQueries({ queryKey: key }); onSaved?.(); };

  const buchen = async (t, minuten) => {
    if (pruefen && !pruefen(tag)) return;
    setBusy(t.id);
    setFehler('');
    const zeiten = findeLuecke(tag, tagesEintraege, minuten, beginnMinute);
    const buchung = {
      projectId: t.project_id, email, durationMinutes: minuten, entryDate: tag,
      startedAt: zeiten.started_at, endedAt: zeiten.ended_at, note: '', ticketId: t.id, quelle: 'luecke',
    };
    try {
      try {
        await bucheZeit(buchung);
      } catch (e) {
        if (!(e?.bestaetigen && window.confirm(e.message))) throw e;
        await bucheZeit({ ...buchung, trotzdem: true });
      }
      fertig();
    } catch (e) {
      if (!e?.bestaetigen) setFehler(e?.message || 'Buchen fehlgeschlagen');
    }
    setBusy('');
  };

  const keineZeit = async (t) => {
    setBusy(t.id);
    setFehler('');
    try {
      await base44.entities.Ticket.update(t.id, { ohne_zeit_grund: 'kein_aufwand', ohne_zeit_von: email, ohne_zeit_am: new Date().toISOString() });
      fertig();
    } catch (e) {
      setFehler(e?.message || 'Speichern fehlgeschlagen');
    }
    setBusy('');
  };

  const knopf = 'h-8 px-2.5 rounded border text-xs font-semibold hover:bg-muted disabled:opacity-50';
  return (
    <div className="bg-white rounded border px-3 py-3 mb-2" style={{ borderColor: STATUS_COLORS.attention }}>
      <p className="flex items-center gap-2 text-sm font-bold" style={{ color: RITTLER.black }}>
        <Clock className="w-4 h-4" style={{ color: STATUS_COLORS.attention }} />
        {offen.length === 1 ? 'Eine erledigte Aufgabe hat' : `${offen.length} erledigte Aufgaben haben`} noch keine Zeit
      </p>
      <div className="divide-y mt-1" style={{ borderColor: RITTLER.line }}>
        {offen.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center gap-2 py-2">
            <div className="flex-1 min-w-[220px]">
              <p className="text-sm font-medium" style={{ color: RITTLER.black }}>{t.title}</p>
              <p className="text-xs" style={{ color: RITTLER.textSecondary }}>{projektLabel(t).voll}</p>
            </div>
            {SCHNELL.map((m) => (
              <button key={m} type="button" className={knopf} disabled={busy === t.id} onClick={() => buchen(t, m)}
                style={{ borderColor: RITTLER.line, color: RITTLER.black }}>{m} min</button>
            ))}
            <button type="button" className="h-8 px-2 text-xs underline disabled:opacity-50" disabled={busy === t.id} onClick={() => keineZeit(t)}
              style={{ color: RITTLER.textSecondary }}>Kein Aufwand</button>
          </div>
        ))}
      </div>
      <p className="text-xs mt-1" style={{ color: RITTLER.textSecondary }}>Nur ein Hinweis — der Tag lässt sich auch so abschließen.</p>
      {fehler && <p className="text-xs mt-1" style={{ color: STATUS_COLORS.critical }}>{fehler}</p>}
    </div>
  );
}
