import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// REGIE: kein Budget, aber eine Stundengrenze je Monat (Entscheidung 28.12.2026).
// Gespeichert in support_kontingent_stunden — Hinweis beim Buchen und Sperre laufen darüber schon.
export const REGIE_GRENZE_MAX = 300;
export const regieGrenzeGueltig = (h) => Number(h) > 0 && Number(h) <= REGIE_GRENZE_MAX;

export default function RegieGrenzeFeld({ value, onChange, pflicht = true }) {
  const leer = value === '' || value == null || Number(value) === 0;
  return (
    <div>
      <Label>Stundengrenze pro Monat{pflicht ? ' *' : ''}</Label>
      <Input type="number" min="0" max={REGIE_GRENZE_MAX} step="0.5" value={leer ? '' : value} onChange={(e) => onChange(e.target.value)} />
      <p className="mt-1 text-xs text-muted-foreground">
        Regie hat kein Budget, verrechnet wird die gebuchte Zeit. Die Grenze ist das, was mit dem Kunden ohne Rückfrage vereinbart ist; wer bucht, sieht den Stand.
      </p>
      {leer && !pflicht && (
        <p className="mt-1 text-xs text-status-attention">Für dieses Regie-Projekt ist noch keine Grenze eingetragen.</p>
      )}
      {!leer && !regieGrenzeGueltig(value) && (
        <p className="mt-1 text-xs text-status-critical">Bitte eine echte Grenze zwischen 0,5 und {REGIE_GRENZE_MAX} Stunden eintragen.</p>
      )}
    </div>
  );
}
