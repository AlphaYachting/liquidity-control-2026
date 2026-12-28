// Wann ist ein Tag für eine Person ein Arbeitstag? (28.12.2026)
// Gleiche Regel wie in der App: src/lib/zeit/arbeitsregel.js und src/lib/arbeitszeit/kalender.js —
// immer gemeinsam ändern. Rechnet in UTC-Mittag, damit die Sommerzeit nichts verschiebt.
const zwei = (n) => String(n).padStart(2, '0');
const datum = (iso) => new Date(`${iso}T12:00:00Z`);
export const wochentag = (iso) => datum(iso).getUTCDay();
export const plusTage = (iso, n) => {
  const d = datum(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function ostersonntag(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return `${jahr}-${zwei(Math.floor((h + l - 7 * m + 114) / 31))}-${zwei(((h + l - 7 * m + 114) % 31) + 1)}`;
}

const cache = {};
// Die 13 gesetzlichen Feiertage in Österreich (ohne 24. und 31. Dezember)
export function istFeiertag(iso) {
  const jahr = Number(iso.slice(0, 4));
  if (!cache[jahr]) {
    const o = ostersonntag(jahr);
    cache[jahr] = new Set([
      ...['01-01', '01-06', '05-01', '08-15', '10-26', '11-01', '12-08', '12-25', '12-26'].map((t) => `${jahr}-${t}`),
      plusTage(o, 1), plusTage(o, 39), plusTage(o, 50), plusTage(o, 60),
    ]);
  }
  return cache[jahr].has(iso);
}

export const arbeitstageVon = (m) => (Array.isArray(m?.arbeitstage) && m.arbeitstage.length
  ? m.arbeitstage.map(Number) : [1, 2, 3, 4, 5]);
export const hatZeitpflicht = (m) => m?.zeitpflicht !== false;
export function istEigenerArbeitstag(iso, m) {
  const w = wochentag(iso);
  return w >= 1 && w <= 5 && !istFeiertag(iso) && arbeitstageVon(m).includes(w);
}

/**
 * Offene Tage einer Person für die Erinnerungsmail. Leere Liste = keine Mail.
 *  - Personen ohne Zeitpflicht und Personen ohne jede Buchung im Rückblick: nie
 *  - freie Tage, Feiertage und Abwesenheiten zählen nicht (außer es wurde gebucht)
 *  - der letzte eigene Arbeitstag wird noch nicht angemahnt: viele schließen ihn erst am Morgen ab
 */
export function tageFuerErinnerung({ heute, mitglied, eintraege = [], abschluesse = [], abwesenheiten = [], pflichtAb, rueckblick = 14 }) {
  if (!hatZeitpflicht(mitglied)) return [];
  const tage = Array.from({ length: rueckblick }, (_, i) => plusTage(heute, i - rueckblick)).filter((t) => t >= pflichtAb);
  if (!eintraege.some((e) => tage.includes(e.entry_date))) return [];
  const abwesend = (t) => abwesenheiten.some((f) => f.type === 'abwesend' && f.day <= t && (f.until || f.day) >= t);
  const gebucht = (t) => eintraege.some((e) => e.entry_date === t);
  const letzter = [...tage].reverse().find((t) => istEigenerArbeitstag(t, mitglied) && !abwesend(t));
  return tage
    .filter((t) => { const w = wochentag(t); return w >= 1 && w <= 5; })
    .filter((t) => istEigenerArbeitstag(t, mitglied) || gebucht(t))
    .filter((t) => !abwesend(t))
    .filter((t) => !letzter || t < letzter)
    .filter((t) => !abschluesse.some((a) => a.tag === t && a.bestaetigt_am));
}
