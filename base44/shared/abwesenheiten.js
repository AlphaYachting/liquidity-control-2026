// Urlaub, Zeitausgleich, Krankenstand, Freistellung, Arzttermin — Abläufe der Funktion `abwesenheit`.
// `db` = base44.asServiceRole.entities
//
// Eine Quelle je Zweck: Der Datensatz Abwesenheit trägt Art und Stand und ist nur für die Person selbst
// und den Inhaber lesbar. Sobald er gilt, legt der Server den für alle lesbaren Zeitraum OHNE Grund als
// FocusDay (type abwesend, mit Vertretung) an. Damit laufen „Mein Tag“ der Vertretung, die Planung und
// die Regel der offenen Tage unverändert weiter.
import {
  wienTag, wienUhr, plusTage, arbeitstageZwischen, urlaubsStand, zeitkontoStand, darfEntscheiden, zustandJetzt,
} from './arbeitszeitKern.js';
import {
  ladeEinstellungen, ladeAbwesenheiten, ladeStempel, ladeFokusAbwesend, zaehltFuerSoll, freigabeRechtVon,
  stempelnAblauf, nachweisNeu,
} from './arbeitszeitDaten.js';

export const BIS_AUF_WEITERES = '2099-12-31';
const MIT_ANTRAG = ['urlaub', 'zeitausgleich', 'freistellung'];
const istTag = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const istUhr = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
const fehler = (text) => ({ fehler: text });
const mail = (v) => String(v || '').trim().toLowerCase();
const ende = (a) => a.bis || '9999-12-31';

async function schonDa(db, email, vorgangId) {
  if (!vorgangId) return null;
  return (await db.Abwesenheit.filter({ person_email: email, vorgang_id: vorgangId }, 'created_date', 1))[0] || null;
}

async function pruefeVertretung(db, email, vertretung) {
  const v = mail(vertretung);
  if (!v) return { v: null };
  if (v === email) return fehler('Die Vertretung muss eine andere Person sein');
  const t = await db.TeamMember.filter({ email: v }, 'name', 1);
  if (!t[0] || t[0].active === false) return fehler('Vertretung nicht gefunden');
  return { v };
}

// Zeitraum für alle sichtbar machen (ohne Grund)
async function fokusAnlegen(db, a) {
  let von = a.von;
  if (a.art === 'krank' && a.ab_uhr) von = plusTage(a.von, 1); // krank nach Hause: ganztägig erst ab morgen
  const until = a.bis || BIS_AUF_WEITERES;
  if (until < von) return null;
  const f = await db.FocusDay.create({
    person_email: a.person_email, day: von, until, type: 'abwesend',
    ...(a.vertretung_email ? { vertretung_email: a.vertretung_email } : {}),
  });
  return f.id;
}
const fokusLoeschen = (db, a) => (a.focusday_id ? db.FocusDay.delete(a.focusday_id).catch(() => null) : null);

// Tagesnachweise im Zeitraum neu rechnen (nur vorhandene, nur bis heute)
async function nachweiseNeu(db, email, von, bis, einst, jetzt) {
  const heute = wienTag(jetzt);
  if (von > heute) return;
  const rows = await db.Tagesnachweis.filter({ person_email: email, tag: { $gte: von, $lte: bis && bis < heute ? bis : heute } }, 'tag', 100).catch(() => []);
  for (const x of rows) await nachweisNeu(db, email, x.tag, einst, { jetzt, auchFest: true }).catch(() => null);
}

// ---------------------------------------------------------------------------
// Stand für die eigene Ansicht

export async function abwesenheitStand(db, email, einst, jetzt = new Date()) {
  const heute = wienTag(jetzt);
  const [eigene, kontoRows, nachweise, fokus, team, alle] = await Promise.all([
    ladeAbwesenheiten(db, email),
    db.Arbeitszeitkonto.filter({ person_email: email }, '-stand_ab', 1).catch(() => []),
    db.Tagesnachweis.filter({ person_email: email }, '-tag', 800).catch(() => []),
    ladeFokusAbwesend(db, email, heute),
    db.TeamMember.filter({ active: { $ne: false } }, 'name', 200).catch(() => []),
    db.FocusDay.filter({ type: 'abwesend', day: { $lte: plusTage(heute, 370) } }, '-day', 500).catch(() => []),
  ]);
  const konto = kontoRows[0] || null;
  const f = fokus.filter((x) => zaehltFuerSoll(x, email));
  const name = Object.fromEntries(team.map((m) => [mail(m.email), m.name]));
  return {
    heute,
    urlaub: urlaubsStand({ email, konto, abwesenheiten: eigene, heute, einst }),
    zeitkonto: zeitkontoStand({ email, konto, nachweise, abwesenheiten: eigene, heute, einst, fokusAbwesend: (t) => f.some((x) => x.day <= t && (x.until || x.day) >= t) }),
    konto: konto ? { stand_ab: konto.stand_ab, urlaub_anspruch: konto.urlaub_anspruch ?? null, urlaubsjahr_beginn: konto.urlaubsjahr_beginn || '01-01', eintritt: konto.eintritt || null } : null,
    eigene: eigene
      .filter((a) => a.status !== 'zurueckgezogen' && ende(a) >= plusTage(heute, -400))
      .map((a) => ({ ...a, tage: a.art === 'arzt' ? null : arbeitstageZwischen(email, a.von, a.bis || heute, einst) })),
    // Eigenes Arbeitszeitmodell — damit der Browser Arbeitstage mit demselben Kern vorrechnen kann
    einst: { neuAb: einst.neuAb, pilot: einst.pilot.includes(email) ? [email] : [], modell: { personen: { [email]: einst.modell.personen?.[email] || [] } } },
    team: team.map((m) => ({ email: mail(m.email), name: m.name })),
    // Wer ist wann weg — ohne Grund
    kalender: alle.filter((x) => (x.until || x.day) >= heute && name[mail(x.person_email)])
      .map((x) => ({ person_email: mail(x.person_email), name: name[mail(x.person_email)], von: x.day, bis: x.until || x.day }))
      .sort((a, b) => a.von.localeCompare(b.von)),
  };
}

// ---------------------------------------------------------------------------
// Stellen und Melden (immer für sich selbst)

export async function beantragen(db, email, e, einst, jetzt = new Date()) {
  const heute = wienTag(jetzt);
  const da = await schonDa(db, email, e.vorgang_id);
  if (da) return { abwesenheit: da, wiederholt: true };
  if (!MIT_ANTRAG.includes(e.art)) return fehler('Art fehlt');
  if (!istTag(e.von) || !istTag(e.bis)) return fehler('Von und Bis fehlen');
  if (e.bis < e.von) return fehler('„Bis“ liegt vor „Von“');
  if (e.bis > plusTage(heute, 550)) return fehler('So weit im Voraus geht es noch nicht');
  // Freistellung (z. B. Pflege) darf man kurz rückwirkend melden, Urlaub und Zeitausgleich nicht
  if (e.von < (e.art === 'freistellung' ? plusTage(heute, -14) : heute)) return fehler('Der Beginn liegt in der Vergangenheit');
  const anlass = String(e.anlass || '').trim().slice(0, 200);
  if (e.art === 'freistellung' && anlass.length < 3) return fehler('Bitte den Anlass angeben');
  if (!arbeitstageZwischen(email, e.von, e.bis, einst)) return fehler('In diesem Zeitraum liegt kein Arbeitstag');
  const [vt, eigene] = await Promise.all([pruefeVertretung(db, email, e.vertretung_email), ladeAbwesenheiten(db, email)]);
  if (vt.fehler) return vt;
  if (eigene.some((a) => a.art !== 'arzt' && ['offen', 'genehmigt', 'gemeldet'].includes(a.status) && a.von <= e.bis && ende(a) >= e.von)) {
    return fehler('In diesem Zeitraum hast du schon eine Abwesenheit eingetragen');
  }
  return { abwesenheit: await db.Abwesenheit.create({
    person_email: email, art: e.art, von: e.von, bis: e.bis, status: 'offen',
    ...(e.art === 'freistellung' ? { anlass } : {}),
    ...(vt.v ? { vertretung_email: vt.v } : {}), ...(e.vorgang_id ? { vorgang_id: e.vorgang_id } : {}),
  }) };
}

// Krank: gilt sofort, ohne Genehmigung, und endet mit dem nächsten Kommen.
// Ist die Person gerade da, wird sie mit ausgestempelt (krank nach Hause).
export async function krankmelden(db, email, e, einst, jetzt = new Date()) {
  const tag = wienTag(jetzt);
  const da = await schonDa(db, email, e.vorgang_id);
  if (da) return { abwesenheit: da, wiederholt: true };
  const bis = e.bis || null;
  if (bis && (!istTag(bis) || bis < tag)) return fehler('„Bis“ liegt vor heute');
  const [vt, eigene, stempel] = await Promise.all([
    pruefeVertretung(db, email, e.vertretung_email), ladeAbwesenheiten(db, email), ladeStempel(db, email, tag),
  ]);
  if (vt.fehler) return vt;
  if (eigene.some((a) => a.art === 'krank' && a.status === 'gemeldet' && a.von <= tag && ende(a) >= tag)) return fehler('Du bist für heute schon krank gemeldet');
  const zustand = zustandJetzt(stempel, jetzt.toISOString()).zustand;
  let abUhr = null;
  if (zustand !== 'weg') {
    const g = await stempelnAblauf(db, email, einst, { art: 'gehen', vorgang_id: `krank:${e.vorgang_id || jetzt.toISOString()}`, notiz: e.notiz || '' }, jetzt);
    if (g.status !== 200) return fehler('Gehen konnte nicht gestempelt werden — bitte erneut versuchen');
    abUhr = wienUhr(jetzt);
  } else {
    const letztes = stempel.filter((s) => (s.status || 'gueltig') === 'gueltig' && s.art === 'gehen').map((s) => s.zeit).sort().pop();
    if (letztes) abUhr = wienUhr(letztes);
  }
  const daten = {
    person_email: email, art: 'krank', von: tag, status: 'gemeldet',
    ...(bis ? { bis } : {}), ...(abUhr ? { ab_uhr: abUhr } : {}),
    ...(vt.v ? { vertretung_email: vt.v } : {}), ...(e.vorgang_id ? { vorgang_id: e.vorgang_id } : {}),
  };
  let a = await db.Abwesenheit.create(daten);
  const fokus = await fokusAnlegen(db, a);
  if (fokus) a = await db.Abwesenheit.update(a.id, { focusday_id: fokus });
  if (abUhr) await nachweisNeu(db, email, tag, einst, { jetzt }).catch(() => null);
  return { abwesenheit: a, gegangen: zustand !== 'weg' };
}

// Arzttermin vorab eintragen: kein Antrag — gezählt wird, was gestempelt und danach freigegeben wird.
export async function arzttermin(db, email, e, jetzt = new Date()) {
  const da = await schonDa(db, email, e.vorgang_id);
  if (da) return { abwesenheit: da, wiederholt: true };
  if (!istTag(e.von) || !istUhr(e.ab_uhr)) return fehler('Tag und Uhrzeit fehlen');
  if (e.von < wienTag(jetzt)) return fehler('Der Termin liegt in der Vergangenheit');
  if (e.bis_uhr && (!istUhr(e.bis_uhr) || e.bis_uhr <= e.ab_uhr)) return fehler('„Bis“ liegt vor „Von“');
  const eigene = await ladeAbwesenheiten(db, email);
  if (eigene.some((a) => a.art === 'arzt' && a.status === 'gemeldet' && a.von === e.von)) return fehler('Für diesen Tag ist schon ein Arzttermin eingetragen');
  return { abwesenheit: await db.Abwesenheit.create({
    person_email: email, art: 'arzt', von: e.von, bis: e.von, ab_uhr: e.ab_uhr, status: 'gemeldet',
    ...(e.bis_uhr ? { bis_uhr: e.bis_uhr } : {}), ...(e.vorgang_id ? { vorgang_id: e.vorgang_id } : {}),
  }) };
}

// Zurückziehen: offene Anträge immer; Genehmigtes und Termine nur, solange sie nicht begonnen haben.
export async function zurueckziehen(db, email, id, jetzt = new Date()) {
  const a = await db.Abwesenheit.get(id).catch(() => null);
  if (!a || a.person_email !== email) return fehler('Nicht gefunden');
  if (a.status === 'zurueckgezogen') return { abwesenheit: a, wiederholt: true };
  const heute = wienTag(jetzt);
  const geht = a.status === 'offen' || (a.status === 'genehmigt' && a.von > heute) || (a.art === 'arzt' && a.status === 'gemeldet' && a.von >= heute);
  if (!geht) return fehler('Schon begonnen — bitte mit Alfons klären');
  await fokusLoeschen(db, a);
  return { abwesenheit: await db.Abwesenheit.update(id, { status: 'zurueckgezogen', focusday_id: null }) };
}

// Voraussichtliches Ende eines Krankenstands angeben (letzter Tag). Gesund heute = einfach Kommen stempeln.
export async function krankBis(db, email, id, bis, jetzt = new Date()) {
  const a = await db.Abwesenheit.get(id).catch(() => null);
  if (!a || a.person_email !== email || a.art !== 'krank' || a.status !== 'gemeldet') return fehler('Nicht gefunden');
  const heute = wienTag(jetzt);
  if (ende(a) < heute) return fehler('Dieser Krankenstand ist schon beendet');
  if (!istTag(bis) || bis < plusTage(heute, -1) || bis < a.von) return fehler('Dieser Tag ist nicht möglich');
  const neu = await db.Abwesenheit.update(id, { bis });
  if (a.focusday_id) await db.FocusDay.update(a.focusday_id, { until: bis }).catch(() => null);
  return { abwesenheit: neu };
}

// Bestätigung anhängen: zu einer Abwesenheit oder zum Arztbesuch (Zeitantrag)
export async function nachweisAnhaengen(db, email, { ziel, id, uri, name }) {
  if (!uri || typeof uri !== 'string' || uri.length > 1000) return fehler('Datei fehlt');
  const tabelle = ziel === 'antrag' ? db.Zeitantrag : db.Abwesenheit;
  const x = await tabelle.get(id).catch(() => null);
  if (!x || x.person_email !== email || (ziel === 'antrag' && x.art !== 'arzt' && x.nachher?.paar !== 'arzt')) return fehler('Nicht gefunden');
  // Nachgereicht nach einer Ablehnung: der Arztbesuch wird noch einmal vorgelegt
  const wieder = ziel === 'antrag' && x.art === 'arzt' && x.status === 'abgelehnt' ? { status: 'offen', entschieden_von: null, entschieden_am: null } : {};
  await tabelle.update(id, { nachweis_uri: uri, nachweis_name: String(name || 'Bestätigung').slice(0, 120), ...wieder });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Entscheiden (Inhaber oder aktive Vertretung)

export async function abwesenheitEntscheiden(db, wer, { id, entscheidung, kommentar = '' }, jetzt = new Date()) {
  const einst = await ladeEinstellungen(db);
  const recht = await freigabeRechtVon(db, wer, einst, wienTag(jetzt));
  const a = await db.Abwesenheit.get(id).catch(() => null);
  if (!recht || !a || !darfEntscheiden(recht, wer, a)) return fehler('Keine Berechtigung');
  if (!['genehmigt', 'abgelehnt'].includes(entscheidung)) return fehler('Entscheidung fehlt');
  const text = String(kommentar).trim();
  if (entscheidung === 'abgelehnt' && text.length < 3) return fehler('Bitte bei Ablehnung kurz begründen');
  const spur = { entschieden_von: wer, entschieden_am: jetzt.toISOString(), kommentar: text };
  // Eine Genehmigung zurücknehmen darf nur der Inhaber
  if (a.status === 'genehmigt' && entscheidung === 'abgelehnt' && recht === 'voll') {
    await fokusLoeschen(db, a);
    const neu = await db.Abwesenheit.update(id, { ...spur, status: 'abgelehnt', focusday_id: null });
    await nachweiseNeu(db, a.person_email, a.von, a.bis, einst, jetzt);
    return { abwesenheit: neu };
  }
  if (a.status !== 'offen') return { abwesenheit: a, unveraendert: true };
  if (entscheidung === 'abgelehnt') return { abwesenheit: await db.Abwesenheit.update(id, { ...spur, status: 'abgelehnt' }) };
  const fokus = await fokusAnlegen(db, a);
  const neu = await db.Abwesenheit.update(id, { ...spur, status: 'genehmigt', focusday_id: fokus });
  await nachweiseNeu(db, a.person_email, a.von, a.bis, einst, jetzt);
  return { abwesenheit: neu };
}

