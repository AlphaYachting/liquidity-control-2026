// YEAR GUARD — eine einzige Stelle für alle sevDesk-Läufe (28.12.2026).
// Belege ab 2025 werden übernommen; 2024 und älter bleiben gesperrt, damit der
// bereinigte Datenstand nach dem Re-Import geschützt ist.
// Vorher stand in fünf Dateien fest [2025, 2026] — ab 01.01.2027 wären neue Rechnungen
// und Aufträge ohne Meldung übersprungen worden. Das Folgejahr zählt immer mit,
// damit vordatierte Belege rund um Silvester nicht durchfallen.
export const ERSTES_JAHR = 2025;

export function sevdeskJahre(jetzt = new Date()) {
  const bis = Math.max(ERSTES_JAHR, jetzt.getUTCFullYear()) + 1;
  return Array.from({ length: bis - ERSTES_JAHR + 1 }, (_, i) => ERSTES_JAHR + i);
}
