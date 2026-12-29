// Prüfskript: Mitarbeiterdaten korrigieren, Übernahmestand anfordern, bestätigen, widersprechen. node tests/mitarbeiterdaten.test.mjs
import assert from 'node:assert/strict';
import { meinStand, bestaetigen, widersprechen, liste, speichern, anfordern, anforderungZurueck, wochenplanVon } from '../base44/shared/mitarbeiterdaten.js';
import { leseEinstellungen } from '../base44/shared/arbeitszeitKern.js';
import { planText, minutenAus, mmttAus, zahlAus, feldWert } from '../src/lib/arbeitszeit/mitarbeiterdaten.js';

const A = 'chef@x.at', C = 'c@x.at', M = 'm@x.at', W = 'weg@x.at', N = 'neu@x.at';
const passt = (r, q) => Object.entries(q || {}).every(([k, v]) => (v && typeof v === 'object' && v.$in ? v.$in.includes(r[k]) : r[k] === v));
function speicherDb() {
  let n = 0; const tab = {};
  return new Proxy({}, { get: (_, name) => {
    tab[name] ||= []; const rows = tab[name];
    return {
      rows,
      async filter(q, s, l = 50) { return structuredClone(rows.filter((x) => passt(x, q)).slice(0, l)); },
      async create(d) { const x = { ...structuredClone(d), id: `${name}${++n}` }; rows.push(x); return structuredClone(x); },
      async update(id, d) { const x = rows.find((r) => r.id === id); if (x._kaputt) throw new Error('netz'); Object.assign(x, structuredClone(d)); return structuredClone(x); },
    };
  } });
}
const voll = { mo: 480, di: 480, mi: 480, do: 480, fr: 480 };
const werte = (k, plan = voll) => ({ eintritt: k.eintritt, probezeit_bis: null, position: k.position ?? null, beschaeftigungsart: null, stand_ab: k.stand_ab, urlaub_rest: k.urlaub_rest, urlaub_anspruch: k.urlaub_anspruch, urlaubsjahr_beginn: k.urlaubsjahr_beginn, zeitkonto_start_min: k.zeitkonto_start_min, wochenplan: plan });
async function aufbau() {
  const db = speicherDb();
  for (const [email, name, active] of [[A, 'Chef', true], [C, 'Clara', true], [M, 'Max', true], [W, 'Weg', false], [N, 'Neu', true]]) await db.TeamMember.create({ email, name, active });
  await db.Setting.create({ key: 'arbeitszeit_modell', value: JSON.stringify({ version: 1, personen: {
    [A]: [{ gueltig_ab: '2026-10-19', stempelt: false, soll_min: null }],
    [C]: [{ gueltig_ab: '2026-10-19', stempelt: true, soll_min: { mo: 510, di: 510, mi: 510, do: 510, fr: 270 } }, { gueltig_ab: '2027-01-01', stempelt: true, soll_min: voll }],
    [M]: [{ gueltig_ab: '2027-01-01', stempelt: true, soll_min: { ...voll, fr: 0 } }],
  } }) });
  await db.Setting.create({ key: 'arbeitszeit_pilot', value: A });
  await db.Arbeitszeitkonto.create({ person_email: C, stand_ab: '2027-01-01', urlaub_rest: 21, urlaub_anspruch: 25, urlaubsjahr_beginn: '08-05', zeitkonto_start_min: 219, eintritt: '2026-08-05' });
  await db.Arbeitszeitkonto.create({ person_email: M, stand_ab: '2027-01-01', urlaub_rest: 6, urlaub_anspruch: 20, urlaubsjahr_beginn: '06-01', zeitkonto_start_min: 1066, eintritt: '2019-06-01' });
  await db.Arbeitszeitkonto.create({ person_email: W, stand_ab: '2027-01-01', urlaub_rest: 41, urlaub_anspruch: 25, urlaubsjahr_beginn: '10-05', zeitkonto_start_min: 0, eintritt: '2020-10-05' });
  await db.Abwesenheit.create({ person_email: M, art: 'urlaub', von: '2027-01-05', bis: '2027-01-07', status: 'genehmigt' });
  return db;
}
const t0 = new Date('2026-12-29T09:00:00Z'); const t1 = new Date('2026-12-30T09:00:00Z'); const t2 = new Date('2027-01-08T09:00:00Z');
const konto = (db, e) => db.Arbeitszeitkonto.rows.find((k) => k.person_email === e);
let n = 0; const fall = async (name, fn) => { await fn(); n += 1; console.log(`ok  ${name}`); };

await fall('Ohne Anforderung gibt es nichts zu bestätigen', async () => {
  const db = await aufbau();
  assert.equal((await meinStand(db, C, t0)).stand.status, 'nicht_angefordert');
  assert.ok((await bestaetigen(db, C, { fassung: 1, personio_geprueft: true }, t0)).fehler);
  assert.equal((await meinStand(db, N, t0)).stand, null);
  assert.ok((await bestaetigen(db, N, { fassung: 1, personio_geprueft: true }, t0)).fehler);
});
await fall('Liste: ohne Inhaber, mit Neuen ohne Daten und mit Ehemaligen', async () => {
  const db = await aufbau(); const l = await liste(db, t0);
  assert.deepEqual(l.personen.map((p) => [p.email, !!p.konto, p.ehemalig]), [[C, true, false], [M, true, false], [W, true, true], [N, false, false]]);
});
await fall('Anfordern: nur Aktive, Frist geprüft; Bestätigen erst nach Personio', async () => {
  const db = await aufbau();
  assert.ok((await anfordern(db, A, { emails: [C], bis: '2026-12-28' }, t0)).fehler);
  assert.equal((await anfordern(db, A, { emails: [C, M, W, N], bis: '2027-01-05' }, t0)).anzahl, 2);
  const s = (await meinStand(db, C, t0)).stand;
  assert.deepEqual([s.status, s.personio, s.frist_vorbei, s.urlaub.frei, s.urlaub.voll], ['angefordert', true, false, 4.33, 21]);
  assert.equal((await meinStand(db, C, t2)).stand.frist_vorbei, true);
  assert.match((await bestaetigen(db, C, { fassung: 1 }, t1)).fehler, /Personio/);
  assert.match((await bestaetigen(db, C, { fassung: 2, personio_geprueft: true }, t1)).fehler, /geändert/);
  assert.equal((await bestaetigen(db, C, { fassung: 1, personio_geprueft: true }, t1)).ok, true);
  assert.equal((await bestaetigen(db, C, { fassung: 1, personio_geprueft: true }, t1)).wiederholt, true);
  assert.equal(konto(db, C).bestaetigt_werte.wochenplan.fr, 480);
  assert.equal(konto(db, C).verlauf.filter((v) => v.art === 'bestaetigt').length, 1);
  assert.equal((await anfordern(db, A, { emails: [C, M], bis: '2027-01-07' }, t1)).anzahl, 1, 'Bestätigte bleiben bestätigt');
});
await fall('Geplanter Urlaub steht einzeln und ist im Stand noch nicht abgezogen', async () => {
  const db = await aufbau(); const s = (await meinStand(db, M, t0)).stand;
  assert.equal(s.urlaub.frei, 6); assert.deepEqual(s.geplant.map((g) => g.tage), [2]);
});
await fall('Widerspruch → Korrektur mit Grund → neu bestätigen', async () => {
  const db = await aufbau();
  await anfordern(db, A, { emails: [C], bis: '2026-12-31' }, t0);
  assert.ok((await widersprechen(db, C, { fassung: 1, personio_geprueft: true, text: 'nö' }, t0)).fehler);
  await widersprechen(db, C, { fassung: 1, personio_geprueft: true, text: 'Zeitkonto ist 4:39' }, t0);
  assert.equal(konto(db, C).bestaetigung, 'einspruch');
  assert.ok((await bestaetigen(db, C, { fassung: 1, personio_geprueft: true }, t0)).fehler);
  const e = { person_email: C, fassung: 1, werte: { ...werte(konto(db, C)), zeitkonto_start_min: 279 } };
  assert.match((await speichern(db, A, e, t1)).fehler, /Grund/);
  const r = await speichern(db, A, { ...e, grund: 'Stunde nachgetragen', antwort: 'Danke' }, t1);
  assert.deepEqual([r.geaendert, r.neuAngefordert], [['zeitkonto_start_min'], true]);
  const s = (await meinStand(db, C, t1)).stand;
  assert.deepEqual([s.status, s.fassung, s.antwort, s.einspruch_text, s.bis], ['angefordert', 2, 'Danke', 'Zeitkonto ist 4:39', '2027-01-02']);
  assert.deepEqual(s.aenderung.felder, [{ feld: 'zeitkonto_start_min', vorher: 219, nachher: 279 }]);
  assert.match((await speichern(db, A, { ...e, grund: 'alt' }, t1)).fehler, /neu öffnen/);
  await bestaetigen(db, C, { fassung: 2, personio_geprueft: true }, t1);
  assert.equal(konto(db, C).bestaetigt_werte.zeitkonto_start_min, 279);
});
await fall('Widerspruch ohne Änderung braucht eine Antwort', async () => {
  const db = await aufbau();
  await anfordern(db, A, { emails: [C], bis: '2027-01-05' }, t0);
  await widersprechen(db, C, { fassung: 1, personio_geprueft: true, text: 'stimmt nicht' }, t0);
  const e = { person_email: C, fassung: 1, werte: werte(konto(db, C)) };
  assert.match((await speichern(db, A, e, t1)).fehler, /Antwort/);
  assert.equal((await speichern(db, A, { ...e, antwort: 'Passt laut Personio' }, t1)).neuAngefordert, true);
  const s = (await meinStand(db, C, t1)).stand;
  assert.deepEqual([s.fassung, s.aenderung, s.antwort], [1, null, 'Passt laut Personio']);
});
await fall('Spätere Änderung der Wochenstunden: eigener Eintrag, alte bleiben, Person bestätigt ohne Personio', async () => {
  const db = await aufbau();
  await anfordern(db, A, { emails: [C], bis: '2027-01-05' }, t0);
  await bestaetigen(db, C, { fassung: 1, personio_geprueft: true }, t0);
  const r = await speichern(db, A, { person_email: C, fassung: 1, werte: werte(konto(db, C), { ...voll, fr: 0 }), plan_ab: '2027-05-01', grund: 'Teilzeit' }, t2);
  assert.deepEqual(r.geaendert, ['wochenplan']);
  const p = JSON.parse(db.Setting.rows[0].value).personen;
  assert.equal(p[C].length, 3); assert.equal(p[M].length, 1); assert.equal(p[A][0].stempelt, false);
  const einst = leseEinstellungen(db.Setting.rows);
  assert.equal(wochenplanVon(C, '2027-01-01', einst).plan.fr, 480); assert.equal(wochenplanVon(C, '2027-05-01', einst).plan.fr, 0);
  const s = (await meinStand(db, C, t2)).stand;
  assert.deepEqual([s.status, s.personio, s.aenderung.felder[0].ab], ['angefordert', false, '2027-05-01']);
  assert.equal((await bestaetigen(db, C, { fassung: 2 }, t2)).ok, true);
});
await fall('Vor der ersten Anforderung löst eine Korrektur kein Fenster aus; Hinweis allein ändert die Fassung nicht', async () => {
  const db = await aufbau();
  await speichern(db, A, { person_email: C, fassung: 1, werte: { ...werte(konto(db, C)), urlaub_rest: 20 }, grund: 'Tippfehler' }, t0);
  assert.deepEqual([konto(db, C).bestaetigung, konto(db, C).fassung], [undefined, 2]);
  await speichern(db, A, { person_email: C, fassung: 2, werte: werte(konto(db, C)), hinweis: 'Personio zeigt 8,32' }, t0);
  assert.deepEqual([konto(db, C).hinweis, konto(db, C).fassung], ['Personio zeigt 8,32', 2]);
  await anfordern(db, A, { emails: [C], bis: '2027-01-05' }, t1);
  assert.equal((await meinStand(db, C, t1)).stand.aenderung, null);
  await anforderungZurueck(db, A, { person_email: C }, t1);
  assert.equal(konto(db, C).bestaetigung, 'nicht_angefordert');
});
await fall('Neue Person eintragen; unsinnige Werte werden abgelehnt; Fehler beim Speichern lässt die Wochenstunden unverändert', async () => {
  const db = await aufbau();
  const w = { eintritt: '2027-02-01', stand_ab: '2027-02-01', urlaub_rest: 25, urlaub_anspruch: 25, urlaubsjahr_beginn: '02-01', zeitkonto_start_min: 0, wochenplan: { ...voll, fr: 240 } };
  for (const x of [{ eintritt: '2027-02-30' }, { urlaub_rest: null }, { urlaubsjahr_beginn: '13-01' }, { zeitkonto_start_min: null }, { wochenplan: { ...voll, mo: 900 } }, { wochenplan: { mo: 0, di: 0, mi: 0, do: 0, fr: 0 } }]) assert.ok((await speichern(db, A, { person_email: N, werte: { ...w, ...x } }, t0)).fehler, JSON.stringify(x));
  assert.ok((await speichern(db, A, { person_email: 'fremd@x.at', werte: w }, t0)).fehler);
  assert.ok((await speichern(db, A, { person_email: N, werte: w }, t0)).konto.id);
  assert.equal((await meinStand(db, N, t0)).stand.werte.wochenplan.fr, 240);
  const vorher = db.Setting.rows[0].value; konto(db, C)._kaputt = true;
  await assert.rejects(speichern(db, A, { person_email: C, fassung: 1, werte: werte(konto(db, C), { ...voll, mo: 240 }), grund: 'Test' }, t0));
  assert.equal(db.Setting.rows[0].value, vorher);
});
await fall('Eingaben und Anzeige', async () => {
  assert.deepEqual([minutenAus('-2:50'), minutenAus('7,5'), minutenAus('8'), minutenAus('x'), minutenAus('−3:15')], [-170, 450, 480, null, -195]);
  assert.deepEqual([mmttAus('5.8.'), mmttAus('20.10'), mmttAus('x'), zahlAus('5,07'), zahlAus('')], ['08-05', '10-20', null, 5.07, null]);
  assert.equal(planText(voll), '40 h · Mo bis Fr je 8:00');
  assert.equal(planText({ mo: 450, di: 450, mi: 450, do: 450, fr: 0 }), '30 h · Mo bis Do je 7:30');
  assert.equal(planText({ mo: 510, di: 510, mi: 510, do: 510, fr: 270 }), '38,5 h · Mo 8:30, Di 8:30, Mi 8:30, Do 8:30, Fr 4:30');
  assert.equal(feldWert('zeitkonto_start_min', -170), '−2:50 h');
});
console.log(`\n${n} Fälle bestanden`);
