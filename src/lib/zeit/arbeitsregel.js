// Wann ist ein Tag für eine Person ein Arbeitstag? (28.12.2026)
// Eine Regel für Buchungssperre, Wochenstreifen und Erinnerungsmail. Dieselbe Logik im
// Backend: base44/shared/arbeitsregel.js — beide Stellen immer gemeinsam ändern.
import { feiertag, istWochenende, wochentag } from '@/lib/arbeitszeit/kalender';

export const STANDARD_ARBEITSTAGE = [1, 2, 3, 4, 5]; // 1 = Montag … 5 = Freitag

export const arbeitstageVon = (mitglied) => (
  Array.isArray(mitglied?.arbeitstage) && mitglied.arbeitstage.length
    ? mitglied.arbeitstage.map(Number)
    : STANDARD_ARBEITSTAGE
);

// Muss diese Person ihre Tage abschließen? Ohne Angabe: ja.
export const hatZeitpflicht = (mitglied) => mitglied?.zeitpflicht !== false;

export const istEigenerArbeitstag = (tag, mitglied) => !istWochenende(tag) && !feiertag(tag)
  && arbeitstageVon(mitglied).includes(wochentag(tag));

// Kurztext für einen Tag ohne Abschlusspflicht, sonst null
export function freierTagText(tag, mitglied) {
  const f = feiertag(tag);
  if (f) return f;
  return istEigenerArbeitstag(tag, mitglied) ? null : 'kein Arbeitstag';
}
