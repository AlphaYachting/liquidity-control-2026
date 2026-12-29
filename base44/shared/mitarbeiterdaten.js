// Mitarbeiterdaten und Übernahmestand — Abläufe der Funktion `mitarbeiterdaten`.
// `db` = base44.asServiceRole.entities
//
// Stammdaten, Urlaubsstand und Zeitkonto liegen in Arbeitszeitkonto, die Wochenstunden im Setting
// arbeitszeit_modell (Einträge mit „gültig ab“). Beides ändert nur der Inhaber, jede Änderung steht im
// Verlauf und muss die Person neu bestätigen. Bestätigt wird genau die Fassung, die sie gesehen hat.
import { leseEinstellungen, modusFuer, plusTage, urlaubsStand, feiertag, wienTag, istArbeitstagVon, tageListe } from './arbeitszeitKern.js';

const mail = (v) => String(v || '').trim().toLowerCase();
const fehler = (text) => ({ fehler: text });
const istTag = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const TAGE = ['mo', 'di', 'mi', 'do', 'fr'];
export const FELD_TEXT = {
  eintritt: 'Eintritt', probezeit_bis: 'Probezeit bis', position: 'Position', beschaeftigungsart: 'Beschäftigung',
  stand_ab: 'Stand ab', urlaub_rest: 'Urlaub offen', urlaub_anspruch: 'Urlaub je Jahr', urlaubsjahr_beginn: 'Urlaubsjahr ab',
  zeitkonto_start_min: 'Zeitkonto', wochenplan: 'Wochenstunden',
};
const WERTE = Object.keys(FELD_TEXT).filter((k) => k !== 'wochenplan');
const zeile = (jetzt, von, art, rest = {}) => ({ am: jetzt.toISOString(), von, art, ...rest });
const status = (k) => k?.bestaetigung || 'nicht_angefordert';

async function ladeEinst(db) {
  const rows = await db.Setting.filter({ key: { $in: ['arbeitszeit_modell', 'arbeitszeit_neu_ab', 'arbeitszeit_pilot'] } }, 'key', 10);
  // Ohne Pilotregel: Pilotpersonen stempeln nur zum Testen und haben hier kein eigenes Soll
  return { einst: { ...leseEinstellungen(rows), pilot: [] }, modellRow: rows.find((r) => r.key === 'arbeitszeit_modell') || null };
}
const ladeKonto = async (db, email) => (await db.Arbeitszeitkonto.filter({ person_email: email }, '-stand_ab', 1))[0] || null;

// Sollminuten Montag bis Freitag laut Modell in der ersten vollen Woche ab `ab`; stempelt = führt diese Person Zeiten?
export function wochenplanVon(email, ab, einst) {
  const wt = new Date(`${ab}T00:00:00Z`).getUTCDay();
  const montag = plusTage(ab, (8 - wt) % 7);
  const plan = {}; let stempelt = true;
  TAGE.forEach((k, i) => { const m = modusFuer(email, plusTage(montag, i), einst); plan[k] = m.sollMin || 0; if (!m.stempelt) stempelt = false; });
  return { plan, stempelt };
}

const werteVon = (konto, plan) => ({ ...Object.fromEntries(WERTE.map((k) => [k, konto?.[k] ?? null])), wochenplan: plan });

// Alles, was das Fenster der Person zeigt — die Vorschau des Inhabers benutzt dieselben Daten.
function standFuer({ konto, abwesenheiten, einst, heute, name }) {
  const email = konto.person_email;
  const { plan } = wochenplanVon(email, konto.stand_ab, einst);
  // Urlaubsstand am Stichtag selbst: noch ohne die danach geplanten Tage, die stehen einzeln darunter
  const u = urlaubsStand({ email, konto, abwesenheiten: [], heute: konto.stand_ab, einst });
  const verlauf = konto.verlauf || [];
  const letzteAnfrage = verlauf.map((v) => v.art).lastIndexOf('geaendert');
  return {
    name, status: status(konto), fassung: konto.fassung || 1,
    bis: konto.bestaetigen_bis || null, frist_vorbei: !!konto.bestaetigen_bis && heute > konto.bestaetigen_bis,
    werte: werteVon(konto, plan), hinweis: konto.hinweis || '', antwort: konto.antwort || '',
    einspruch_text: konto.einspruch_text || '',
    urlaub: u ? { frei: u.frei, voll: u.freiVoll, wartezeitBis: u.wartezeitBis } : null,
    // Personio prüfen gehört zur ersten Bestätigung; spätere Änderungen kommen aus diesem Tool
    personio: !konto.erstmals_bestaetigt_am,
    aenderung: letzteAnfrage >= 0 && (konto.angefordert_am || '') <= verlauf[letzteAnfrage].am ? verlauf[letzteAnfrage] : null,
    geplant: abwesenheiten.filter((a) => a.art !== 'arzt' && ['offen', 'genehmigt'].includes(a.status) && (a.bis || a.von) >= konto.stand_ab)
      .sort((a, b) => a.von.localeCompare(b.von))
      .map((a) => ({ art: a.art, von: a.von, bis: a.bis || a.von, status: a.status, tage: tageListe(a.von, a.bis || a.von).filter((t) => !feiertag(t) && istArbeitstagVon(email, t, einst)).length })),
  };
}

// ---------------------------------------------------------------------------
// Für die Person selbst

export async function meinStand(db, email, jetzt = new Date()) {
  const [konto, { einst }, abwesenheiten] = await Promise.all([
    ladeKonto(db, email), ladeEinst(db), db.Abwesenheit.filter({ person_email: email }, '-von', 200).catch(() => []),
  ]);
  if (!konto) return { stand: null };
  return { stand: standFuer({ konto, abwesenheiten, einst, heute: wienTag(jetzt) }) };
}

function pruefeAntwort(konto, e) {
  if (!konto) return fehler('Für dich ist noch kein Stand eingetragen');
  if (status(konto) !== 'angefordert') return fehler('Hier ist gerade nichts zu bestätigen');
  if (Number(e.fassung) !== (konto.fassung || 1)) return fehler('Die Daten wurden inzwischen geändert. Bitte sieh sie dir noch einmal an.');
  if (!konto.erstmals_bestaetigt_am && e.personio_geprueft !== true) return fehler('Bitte prüfe zuerst deine Daten in Personio');
  return null;
}

export async function bestaetigen(db, email, e, jetzt = new Date()) {
  const [konto, { einst }] = await Promise.all([ladeKonto(db, email), ladeEinst(db)]);
  if (konto && status(konto) === 'bestaetigt' && Number(e.fassung) === (konto.fassung || 1)) return { ok: true, wiederholt: true };
  const f = pruefeAntwort(konto, e);
  if (f) return f;
  const am = jetzt.toISOString();
  await db.Arbeitszeitkonto.update(konto.id, {
    bestaetigung: 'bestaetigt', bestaetigt_am: am, einspruch_text: '', antwort: '', erstmals_bestaetigt_am: konto.erstmals_bestaetigt_am || am,
    bestaetigt_werte: { fassung: konto.fassung || 1, ...werteVon(konto, wochenplanVon(email, konto.stand_ab, einst).plan) },
    verlauf: [...(konto.verlauf || []), zeile(jetzt, email, 'bestaetigt', { fassung: konto.fassung || 1, personio_geprueft: e.personio_geprueft === true })],
  });
  return { ok: true };
}

export async function widersprechen(db, email, e, jetzt = new Date()) {
  const konto = await ladeKonto(db, email);
  if (konto && status(konto) === 'einspruch') return { ok: true, wiederholt: true };
  const f = pruefeAntwort(konto, e);
  if (f) return f;
  const text = String(e.text || '').trim().slice(0, 1000);
  if (text.length < 5) return fehler('Bitte schreib kurz, was nicht stimmt');
  await db.Arbeitszeitkonto.update(konto.id, {
    bestaetigung: 'einspruch', einspruch_text: text, einspruch_am: jetzt.toISOString(), antwort: '',
    verlauf: [...(konto.verlauf || []), zeile(jetzt, email, 'einspruch', { text, fassung: konto.fassung || 1 })],
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Für den Inhaber

export async function liste(db, jetzt = new Date()) {
  const [team, konten, { einst }, abwesend] = await Promise.all([
    db.TeamMember.filter({}, 'name', 200), db.Arbeitszeitkonto.filter({}, '-stand_ab', 200), ladeEinst(db), db.Abwesenheit.filter({}, '-von', 1000).catch(() => []),
  ]);
  const heute = wienTag(jetzt);
  const personen = team.map((m) => {
    const email = mail(m.email);
    const konto = konten.find((k) => mail(k.person_email) === email) || null;
    const ab = konto?.stand_ab || heute;
    const { plan, stempelt } = wochenplanVon(email, ab, einst);
    return {
      email, name: m.name, ehemalig: m.active === false, stempelt, wochenplan: plan, konto,
      stand: konto ? standFuer({ konto, abwesenheiten: abwesend.filter((a) => mail(a.person_email) === email), einst, heute, name: m.name }) : null,
    };
  }).filter((p) => p.konto || (!p.ehemalig && p.stempelt));
  return { heute, personen };
}

const zahlOk = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
function pruefeWerte(w) {
  if (!istTag(w.stand_ab)) return '„Stand ab“ fehlt';
  if (!istTag(w.eintritt)) return 'Das Eintrittsdatum fehlt';
  if (w.probezeit_bis && !istTag(w.probezeit_bis)) return '„Probezeit bis“ ist kein Datum';
  if (!zahlOk(w.urlaub_rest, -100, 200)) return '„Urlaub offen“ ist keine gültige Zahl';
  if (!zahlOk(w.urlaub_anspruch, 0, 60)) return '„Urlaub je Jahr“ ist keine gültige Zahl';
  if (!/^\d{2}-\d{2}$/.test(w.urlaubsjahr_beginn || '') || !istTag(`2028-${w.urlaubsjahr_beginn}`)) return '„Urlaubsjahr ab“ ist kein Tag';
  if (!zahlOk(w.zeitkonto_start_min, -60000, 60000) || !Number.isInteger(w.zeitkonto_start_min)) return 'Das Zeitkonto ist nicht lesbar';
  if (TAGE.some((k) => !zahlOk(w.wochenplan?.[k], 0, 720) || !Number.isInteger(w.wochenplan[k]))) return 'Die Wochenstunden sind nicht lesbar (höchstens 12 Stunden je Tag)';
  if (!TAGE.some((k) => w.wochenplan[k] > 0)) return 'Mindestens ein Arbeitstag braucht Stunden';
  return null;
}
const gleich = (a, b) => (a && typeof a === 'object' ? TAGE.every((k) => a[k] === b?.[k]) : (a ?? null) === (b ?? null));

// e: { person_email, fassung, werte, plan_ab, grund, hinweis, antwort }
export async function speichern(db, wer, e, jetzt = new Date()) {
  const email = mail(e.person_email);
  const [team, konto, { einst, modellRow }] = await Promise.all([db.TeamMember.filter({ email }, 'name', 1), ladeKonto(db, email), ladeEinst(db)]);
  if (!team[0]) return fehler('Person nicht gefunden');
  if (konto && Number(e.fassung) !== (konto.fassung || 1)) return fehler('Die Daten wurden inzwischen geändert. Bitte neu öffnen.');
  const w = { ...Object.fromEntries(WERTE.map((k) => [k, e.werte?.[k] === '' || e.werte?.[k] === undefined ? null : e.werte[k]])), wochenplan: e.werte?.wochenplan };
  const f = pruefeWerte(w);
  if (f) return fehler(f);
  const planAb = e.plan_ab || w.stand_ab;
  if (!istTag(planAb)) return fehler('„Gilt ab“ ist kein Datum');
  // Verglichen wird mit dem Plan, der am „Gilt ab“ bisher gilt
  const planVorher = wochenplanVon(email, planAb, einst).plan;
  const vorher = konto ? werteVon(konto, planVorher) : null;
  const felder = [...WERTE, 'wochenplan'].filter((k) => !gleich(w[k], vorher ? vorher[k] : k === 'wochenplan' ? planVorher : null));
  const planNeu = felder.includes('wochenplan');
  const hinweis = String(e.hinweis ?? konto?.hinweis ?? '').trim().slice(0, 1000);
  const antwort = String(e.antwort || '').trim().slice(0, 1000);
  const grund = String(e.grund || '').trim().slice(0, 500);
  const st = status(konto);
  if (konto && felder.length && grund.length < 3) return fehler('Bitte gib einen Grund an. Die Person sieht ihn.');
  if (st === 'einspruch' && !felder.length && antwort.length < 3) return fehler('Bitte ändere etwas oder schreib eine Antwort');

  if (planNeu) {
    if (!modellRow) return fehler('Das Arbeitszeitmodell fehlt in den Einstellungen');
    let modell;
    try { modell = JSON.parse(modellRow.value); } catch { return fehler('Das Arbeitszeitmodell ist nicht lesbar'); }
    if (!modell?.personen) return fehler('Das Arbeitszeitmodell ist nicht lesbar');
    const alt = modell.personen[email] || [];
    modell.personen[email] = [...alt.filter((x) => x.gueltig_ab !== planAb), { gueltig_ab: planAb, stempelt: true, soll_min: Object.fromEntries(TAGE.map((k) => [k, w.wochenplan[k]])) }]
      .sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab));
    await db.Setting.update(modellRow.id, { value: JSON.stringify(modell) });
  }
  const werte = Object.fromEntries(WERTE.map((k) => [k, w[k]]));
  const protokoll = [...(konto?.verlauf || [])];
  if (!konto) protokoll.push(zeile(jetzt, wer, 'angelegt'));
  else if (felder.length) {
    protokoll.push(zeile(jetzt, wer, 'geaendert', {
      grund, felder: felder.map((k) => ({ feld: k, vorher: vorher[k], nachher: w[k], ...(k === 'wochenplan' ? { ab: planAb } : {}) })), ...(antwort ? { text: antwort } : {}),
    }));
  } else if (antwort) protokoll.push(zeile(jetzt, wer, 'antwort', { text: antwort }));
  // Nach einer Korrektur oder Antwort bestätigt die Person neu — außer es wurde noch nie angefordert
  const neuAnfordern = st !== 'nicht_angefordert' && (felder.length > 0 || (st === 'einspruch' && !!antwort));
  const daten = {
    person_email: email, ...werte, hinweis, verlauf: protokoll,
    fassung: konto ? (konto.fassung || 1) + (felder.length ? 1 : 0) : 1,
    ...(antwort ? { antwort } : {}),
    ...(neuAnfordern ? { bestaetigung: 'angefordert', angefordert_am: jetzt.toISOString(), bestaetigen_bis: frist(konto.bestaetigen_bis, jetzt), ...(antwort ? {} : { antwort: '' }) } : {}),
  };
  let neu;
  try {
    neu = konto ? await db.Arbeitszeitkonto.update(konto.id, daten) : await db.Arbeitszeitkonto.create({ ...daten, bestaetigung: 'nicht_angefordert' });
  } catch (err) {
    // Wochenstunden zurücksetzen, sonst wären sie geändert, ohne dass es im Verlauf steht
    if (planNeu) await db.Setting.update(modellRow.id, { value: modellRow.value }).catch(() => null);
    throw err;
  }
  return { konto: neu, geaendert: felder, neuAngefordert: neuAnfordern };
}
// Nach einer Korrektur bleiben mindestens drei Tage Zeit
const frist = (bis, jetzt) => { const min = plusTage(wienTag(jetzt), 3); return bis && bis > min ? bis : min; };

export async function anfordern(db, wer, { emails = [], bis }, jetzt = new Date()) {
  const heute = wienTag(jetzt);
  if (!istTag(bis) || bis < heute) return fehler('Bitte eine Frist ab heute wählen');
  const wen = new Set(emails.map(mail));
  const [konten, team] = await Promise.all([db.Arbeitszeitkonto.filter({}, 'person_email', 200), db.TeamMember.filter({}, 'name', 200)]);
  const aktiv = new Set(team.filter((m) => m.active !== false).map((m) => mail(m.email)));
  const ziele = konten.filter((k) => wen.has(mail(k.person_email)) && aktiv.has(mail(k.person_email)) && ['nicht_angefordert', 'angefordert'].includes(status(k)));
  for (const k of ziele) {
    const erneut = status(k) === 'angefordert';
    await db.Arbeitszeitkonto.update(k.id, {
      bestaetigung: 'angefordert', bestaetigen_bis: bis, ...(erneut ? {} : { angefordert_am: jetzt.toISOString() }),
      verlauf: [...(k.verlauf || []), zeile(jetzt, wer, erneut ? 'frist' : 'angefordert', { bis })],
    });
  }
  return { anzahl: ziele.length };
}

export async function anforderungZurueck(db, wer, { person_email }, jetzt = new Date()) {
  const k = await ladeKonto(db, mail(person_email));
  if (!k || status(k) !== 'angefordert') return fehler('Hier ist nichts angefordert');
  await db.Arbeitszeitkonto.update(k.id, { bestaetigung: 'nicht_angefordert', verlauf: [...(k.verlauf || []), zeile(jetzt, wer, 'zurueckgenommen')] });
  return { ok: true };
}
