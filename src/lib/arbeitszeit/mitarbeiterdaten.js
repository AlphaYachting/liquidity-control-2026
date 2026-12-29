import { WOCHENTAG, dauer, saldo } from './wienZeit.js';

// Mitarbeiterdaten und Übernahmestand: Anzeigeformate und Eingaben. Gerechnet und geprüft wird am Server.
// TAGE und FELD_TEXT stehen gleich in base44/shared/mitarbeiterdaten.js (geprüft in tests/kernKopie.test.mjs)
export const TAGE = ['mo', 'di', 'mi', 'do', 'fr'];
export const FELD_TEXT = {
  eintritt: 'Eintritt', probezeit_bis: 'Probezeit bis', position: 'Position', beschaeftigungsart: 'Beschäftigung',
  stand_ab: 'Stand ab', urlaub_rest: 'Urlaub offen', urlaub_anspruch: 'Urlaub je Jahr', urlaubsjahr_beginn: 'Urlaubsjahr ab',
  zeitkonto_start_min: 'Zeitkonto', wochenplan: 'Wochenstunden',
};
export const DATEN_KEY = ['mitarbeiterdaten'];
export const PERSONIO = 'https://rittler.app.personio.com';

export const zahlText = (n) => (n === null || n === undefined ? '—' : String(n).replace('.', ','));
export const datumText = (t) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '—');
export const mmttText = (v) => (v ? `${v.slice(3)}.${v.slice(0, 2)}.` : '—');

// „40 h · Mo bis Fr je 8:00“ oder einzeln, wenn die Tage verschieden lang sind
export function planText(plan) {
  if (!plan) return '—';
  const tage = TAGE.filter((k) => plan[k] > 0);
  if (!tage.length) return 'kein Soll';
  const summe = `${zahlText(Math.round(tage.reduce((s, k) => s + plan[k], 0) / 6) / 10)} h`;
  const gleich = tage.every((k) => plan[k] === plan[tage[0]]);
  const amStueck = tage.every((k, i) => i === 0 || TAGE.indexOf(k) === TAGE.indexOf(tage[i - 1]) + 1);
  if (gleich && amStueck && tage.length > 1) return `${summe} · ${WOCHENTAG[tage[0]]} bis ${WOCHENTAG[tage[tage.length - 1]]} je ${dauer(plan[tage[0]])}`;
  return `${summe} · ${tage.map((k) => `${WOCHENTAG[k]} ${dauer(plan[k])}`).join(', ')}`;
}

export function feldWert(feld, wert) {
  if (wert === null || wert === undefined || wert === '') return '—';
  if (['eintritt', 'probezeit_bis', 'stand_ab'].includes(feld)) return datumText(wert);
  if (feld === 'urlaubsjahr_beginn') return mmttText(wert);
  if (feld === 'zeitkonto_start_min') return `${saldo(wert)} h`;
  if (feld === 'wochenplan') return planText(wert);
  if (feld === 'urlaub_rest' || feld === 'urlaub_anspruch') return `${zahlText(wert)} Tage`;
  return String(wert);
}

// Eingaben lesen; null = nicht lesbar
export function minutenAus(eingabe) {
  const v = String(eingabe ?? '').trim().replace('−', '-');
  if (!v) return 0;
  const m = v.match(/^([+-]?)(\d{1,4}):([0-5]\d)$/);
  if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  const z = Number(v.replace(',', '.'));
  return Number.isFinite(z) ? Math.round(z * 60) : null;
}
export const zahlAus = (v) => { const z = Number(String(v ?? '').trim().replace(',', '.')); return String(v ?? '').trim() !== '' && Number.isFinite(z) ? z : null; };
export function mmttAus(v) {
  const m = String(v ?? '').trim().match(/^(\d{1,2})\.\s?(\d{1,2})\.?$/);
  return m ? `${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
