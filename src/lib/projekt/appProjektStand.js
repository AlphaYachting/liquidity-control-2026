import { fmtDate, todayIso } from '@/components/sprint/sprintConfig';
import { fensterEnde, istUeberfaellig } from '@/lib/sprint/faelligkeit';

// Projektstand im Projekt-Cockpit aus den App-Daten (Entscheidung 16.12.2026) —
// statt der eingefrorenen aWork-Abzüge. Gleiche Rechenregeln wie im Projektkopf.

const OFFENE_SPRINTS = ['geplant', 'laufend'];

// Gebucht gesamt in Stunden: aWork-Stand bis zur Umstellung plus alle Buchungen in der App
// (wie BehaelterKopf, behaelterStatus und kontingentGesperrt).
export const gebuchtGesamtStunden = (project, appStunden) =>
  (Number(project?.awork_altstand_stunden) || 0) + (Number(appStunden) || 0);

// Budgetstunden: Pauschalprojekt bzw. am Projekt hinterlegt, sonst Summe der Sprint-Sollstunden.
export function budgetStunden(project, sprints = []) {
  if (Number(project?.target_hours) > 0) return Number(project.target_hours);
  return sprints.reduce((s, sp) => s + (Number(sp.target_hours) || 0), 0);
}

// Nächster Liefertermin eines noch nicht gelieferten Sprints
export function naechsterLiefertermin(sprints = []) {
  return sprints
    .filter((s) => OFFENE_SPRINTS.includes(s.status) && s.delivery_date)
    .map((s) => s.delivery_date)
    .sort()[0] || null;
}

// Aufgaben-Kennzahlen aus Tickets (archivierte sind bereits ausgefiltert)
export function ticketKennzahlen(tickets = []) {
  const heute = todayIso();
  const offen = tickets.filter((t) => t.status !== 'erledigt');
  const fristen = offen.map(fensterEnde).filter(Boolean).sort();
  return {
    gesamt: tickets.length,
    erledigt: tickets.length - offen.length,
    offen: offen.length,
    wartet: offen.filter((t) => t.status === 'wartet').length,
    ueberfaellig: offen.filter((t) => istUeberfaellig(t, heute)).length,
    naechsteFrist: fristen[0] || null,
    erledigtProzent: tickets.length ? Math.round(((tickets.length - offen.length) / tickets.length) * 100) : 0,
  };
}

// Gleiche Form wie computeProjectState (aworkProjectState.js), damit ProjectStateCell unverändert bleibt.
export function appProjektStand({ tickets = [], sprints = [], gebuchtH = 0, budgetH = 0 }) {
  const heute = todayIso();
  const k = ticketKennzahlen(tickets);
  const termine = [k.naechsteFrist, naechsterLiefertermin(sprints)].filter(Boolean).sort();
  const frist = termine[0] || null;

  let status = 'plan';
  let dueLabel = 'kein Termin';
  if (k.ueberfaellig > 0) {
    status = 'critical';
    dueLabel = `${k.ueberfaellig} ${k.ueberfaellig === 1 ? 'Aufgabe' : 'Aufgaben'} überfällig`;
  } else if (frist) {
    const rest = Math.round((new Date(`${frist}T00:00:00`) - new Date(`${heute}T00:00:00`)) / 86400000);
    if (rest < 0) { status = 'critical'; dueLabel = `überfällig seit ${Math.abs(rest)} Tagen`; }
    else if (rest <= 7) { status = 'attention'; dueLabel = `fällig in ${rest} Tagen`; }
    else dueLabel = `fällig am ${fmtDate(frist)}`;
  }

  const pct = budgetH > 0 ? (gebuchtH / budgetH) * 100 : 0;
  return {
    status,
    dueLabel,
    dueDate: frist,
    tasksText: k.gesamt > 0 ? `${k.offen} von ${k.gesamt} offen` : 'keine Aufgaben',
    budgetPct: pct > 70 ? Math.round(pct) : null,
    blocked: 0,
    stale: false,
    staleTitle: null,
    leistungProzent: k.erledigtProzent,
  };
}
