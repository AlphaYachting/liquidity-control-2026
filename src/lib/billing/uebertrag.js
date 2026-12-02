// Monatsübertrag der Verrechnungsplanung — Anzeigehilfen (02.12.2026).
// Die Regeln selbst stehen im Backend (base44/shared/abrechnungUebertrag.js, Funktion abrechnungUebertrag).

export function verlaufListe(plan) {
  try {
    const v = JSON.parse(plan?.uebertrag_verlauf || '[]');
    return Array.isArray(v) ? v.filter(Boolean) : [];
  } catch {
    return [];
  }
}

// Ist die Planung aus einem früheren Monat hierher gewandert (automatisch oder händisch)?
export const istUebertragen = (plan) => verlaufListe(plan).length > 0;

// Etikett für eine übertragene Planung: „↷ aus November“ bzw. „↷ seit August · 4. Monat“
export function uebertragEtikett(plan, monatLabel) {
  const verlauf = verlaufListe(plan);
  if (!verlauf.length) return null;
  const kurz = (ym) => (monatLabel(ym) || ym).split(' ')[0];
  if (verlauf.length === 1) return `↷ aus ${kurz(verlauf[0])}`;
  const seit = plan.postponed_from_month || verlauf[0];
  return `↷ seit ${kurz(seit)} · ${verlauf.length + 1}. Monat`;
}

// Monat, in den eine händisch verschobene Planung den Verlauf fortschreibt:
// nur wenn der alte Monat schon begonnen hat (Vormonat oder laufender Monat).
export function verlaufNachVerschieben(plan, aktuellerMonat) {
  const verlauf = verlaufListe(plan);
  const alt = plan?.planning_month;
  if (!alt || alt > aktuellerMonat || verlauf.includes(alt)) return null;
  return { uebertrag_verlauf: JSON.stringify([...verlauf, alt]), uebertrag_anzahl: (Number(plan.uebertrag_anzahl) || 0) + 1 };
}
