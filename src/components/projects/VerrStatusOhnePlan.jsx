import React from 'react';
import { h1 } from '@/lib/sprint/behaelterZahlen';

const NACH_STUNDEN = ['regie', 'support', 'container'];

// Spalte „Verr.-Status“, wenn für das Cockpit keine Monatsplanung existiert (16.12.2026):
// statt „—“ sichtbar „nicht geplant“; bei Retainer und Regie zusätzlich die gebuchten,
// noch nicht verrechneten Stunden aus den Zeitbuchungen.
export default function VerrStatusOhnePlan({ app }) {
  const offenH = app && NACH_STUNDEN.includes(app.typ) ? app.offenH : 0;
  return (
    <div className="space-y-0.5" title="Für dieses Cockpit gibt es keine Abrechnungsplanung für diesen oder den nächsten Monat">
      <span className="text-xs rounded px-1.5 py-0.5 bg-slate-100 text-slate-500">nicht geplant</span>
      {offenH > 0 && <p className="text-xs text-status-attention">{h1(offenH)} h offen</p>}
    </div>
  );
}
