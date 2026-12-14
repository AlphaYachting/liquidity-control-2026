// Monatsauswertung der EIGENEN Buchungen — reine Rechnung, keine Abfragen.
// Dieselben Regeln wie die Tagesbilanz (werteTagAus): verrechenbar = verrechenbar !== false,
// gezählt wird duration_minutes aller Buchungen des Tages (Korrekturen eingeschlossen).
// So ergeben die Tageswerte aus „Meine Zeiten“ zusammen genau den Monatswert.
import { wochentage } from './tagesAuswertung';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export const ARTEN = [
  { key: 'sprint', label: 'Pauschalprojekte' },
  { key: 'paket', label: 'Retainer' },
  { key: 'aufwand', label: 'Support und Regie' },
  { key: 'support', label: 'Support im Kontingent' },
  { key: 'intern', label: 'Intern' },
  { key: 'sonst', label: 'Ohne Zuordnung' },
];
const ART_KEYS = ARTEN.map((a) => a.key);

const min = (e) => Number(e.duration_minutes) || 0;
const zwei = (n) => String(n).padStart(2, '0');

export const monatVon = (iso) => String(iso || '').slice(0, 7);

export const monatsName = (monat) => {
  const [j, m] = monat.split('-').map(Number);
  return `${MONATE[m - 1] || monat} ${j}`;
};

export const verschiebeMonat = (monat, n) => {
  const [j, m] = monat.split('-').map(Number);
  const d = new Date(j, m - 1 + n, 1);
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}`;
};

// Erster und letzter Kalendertag des Monats 'JJJJ-MM'.
export const monatsGrenzen = (monat) => {
  const [j, m] = monat.split('-').map(Number);
  const letzter = new Date(j, m, 0).getDate();
  return { von: `${monat}-01`, bis: `${monat}-${zwei(letzter)}` };
};

// Kalenderwoche nach ISO 8601.
export const kalenderwoche = (iso) => {
  const [j, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(j, m - 1, d));
  const wt = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wt);
  const jahresbeginn = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - jahresbeginn) / 86400000 + 1) / 7);
};

const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

const summen = (rows) => {
  const gebucht = rows.reduce((s, e) => s + min(e), 0);
  const verr = rows.filter((e) => e.verrechenbar !== false).reduce((s, e) => s + min(e), 0);
  const tage = new Set(rows.map((e) => e.entry_date)).size;
  return { gebucht, verr, nv: gebucht - verr, tage, schnitt: tage ? gebucht / tage : 0 };
};

const anteil = (teil, ganz) => (ganz > 0 ? Math.round((teil / ganz) * 100) : 0);

// eintraege: eigene Buchungen (dürfen über den Monat hinausgehen — es wird gefiltert).
// heute: der laufende Tag zählt nicht mit, er würde Schnitt und Anteile verzerren.
// projektVon: (eintrag) => Anzeigename des Projekts.
export function werteMonatAus({ eintraege = [], monat, heute, projektVon = () => 'Projekt' }) {
  const rows = eintraege.filter((e) => monatVon(e.entry_date) === monat && (!heute || e.entry_date < heute));
  const gesamt = summen(rows);

  const jeArt = Object.fromEntries(ART_KEYS.map((k) => [k, 0]));
  for (const e of rows) jeArt[ART_KEYS.includes(e.kategorie) ? e.kategorie : 'sonst'] += min(e);
  const arten = ARTEN
    .map((a) => ({ ...a, minuten: jeArt[a.key], anteil: anteil(jeArt[a.key], gesamt.gebucht) }))
    .filter((a) => a.minuten > 0);

  const jeWoche = {};
  for (const e of rows) {
    const montag = wochentage(e.entry_date)[0];
    (jeWoche[montag] = jeWoche[montag] || []).push(e);
  }
  const wochen = Object.keys(jeWoche).sort().map((montag) => {
    const w = jeWoche[montag];
    const daten = w.map((e) => e.entry_date).sort();
    const von = daten[0];
    const bis = daten[daten.length - 1];
    return {
      montag,
      ersterTag: von,
      label: `KW ${kalenderwoche(von)} · ${von === bis ? kurz(von) : `${von.slice(8, 10)}.–${kurz(bis)}`}`,
      ...summen(w),
    };
  });

  const jeGrund = {};
  for (const e of rows.filter((r) => r.verrechenbar === false)) {
    const k = e.nicht_verrechenbar_grund || 'ohne Grund';
    jeGrund[k] = (jeGrund[k] || 0) + min(e);
  }
  const gruende = Object.entries(jeGrund).sort((a, b) => b[1] - a[1]);

  const jeProjekt = {};
  for (const e of rows) {
    const k = e.project_id || 'ohne';
    if (!jeProjekt[k]) jeProjekt[k] = { id: k, label: projektVon(e), kategorie: e.kategorie, minuten: 0 };
    jeProjekt[k].minuten += min(e);
  }
  const projekte = Object.values(jeProjekt).sort((a, b) => b.minuten - a.minuten);

  return {
    ...gesamt,
    anzahl: rows.length,
    verrAnteil: anteil(gesamt.verr, gesamt.gebucht),
    nvAnteil: anteil(gesamt.nv, gesamt.gebucht),
    arten,
    wochen,
    gruende,
    projekte,
    mehraufwand: rows.filter((e) => e.mehrleistung).reduce((s, e) => s + min(e), 0),
    ueberKontingent: rows.filter((e) => e.ueber_kontingent).reduce((s, e) => s + min(e), 0),
    eintraege: rows,
  };
}
