// Prüfskript: Arztbesuch, Homeoffice, Urlaub, Krank, Vertretung, Vorsortierung. node tests/abwesenheiten.test.mjs
import assert from 'node:assert/strict';
import { wienZeitpunkt, leseEinstellungen, urlaubsStand, zeitkontoStand, urlaubFreiFuer, wartezeitEnde } from '../base44/shared/arbeitszeitKern.js';
import { stempelnAblauf, statusAntwort, statusAbfrage, ortSetzen } from '../base44/shared/arbeitszeitDaten.js';
import { antragStellen, antraegeEntscheiden } from '../base44/shared/arbeitszeitAntraege.js';
import { beantragen, krankmelden, krankBis, arzttermin, zurueckziehen, abwesenheitEntscheiden, abwesenheitStand, nachweisAnhaengen } from '../base44/shared/abwesenheiten.js';
import { freigabenListe } from '../base44/shared/freigaben.js';

function passt(row, q) {
  return Object.entries(q || {}).every(([k, v]) => {
    const w = row[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('$in' in v && !v.$in.includes(w)) return false;
      if ('$ne' in v && w === v.$ne) return false;
      if ('$lte' in v && !(w <= v.$lte)) return false;
      if ('$gte' in v && !(w >= v.$gte)) return false;
      return true;
    }
    return w === v;
  });
}
const C = 'c.rieder@rittler.co', S = 's.haslinger@rittler.co', J = 'j.soliman@rittler.co', A = 'a.rittler@rittler.co';
const soll = { mo: 510, di: 510, mi: 510, do: 510, fr: 270 };
const settings = (extra = []) => [
  { key: 'arbeitszeit_neu_ab', value: '2027-01-04' },
  { key: 'arbeitszeit_vertretung', value: JSON.stringify({ email: S, aktiv: false }) },
  { key: 'arbeitszeit_modell', value: JSON.stringify({ personen: Object.fromEntries([C, S, J].map((m) => [m, [{ gueltig_ab: '2027-01-01', stempelt: true, soll_min: soll }]])) }) },
  ...extra,
];
function speicherDb() {
  let n = 0;
  const tab = {};
  const tabelle = (name) => {
    tab[name] = tab[name] || [];
    const rows = tab[name];
    return {
      rows,
      async filter(q, sort, limit = 50) {
        let r = rows.filter((x) => passt(x, q));
        if (sort) { const ab = sort.startsWith('-'); const f = ab ? sort.slice(1) : sort; r = r.slice().sort((a, b) => String(a[f] ?? '').localeCompare(String(b[f] ?? '')) * (ab ? -1 : 1)); }
        return r.slice(0, limit).map((x) => ({ ...x }));
      },
      async get(id) { const x = rows.find((r) => r.id === id); if (!x) throw new Error('not found'); return { ...x }; },
      async create(d) { const x = { ...d, id: `${name}${++n}`, created_by: 'service+x@no-reply.base44.com', created_date: new Date(Date.UTC(2027, 0, 1) + n).toISOString() }; rows.push(x); return { ...x }; },
      async update(id, d) { const x = rows.find((r) => r.id === id); Object.assign(x, d); return { ...x }; },
      async delete(id) { const i = rows.findIndex((r) => r.id === id); if (i >= 0) rows.splice(i, 1); },
    };
  };
  const db = new Proxy({}, { get: (_, name) => tabelle(name) });
  db.Setting.rows.push(...settings());
  for (const [m, name] of [[C, 'Carina'], [S, 'Sebastian'], [J, 'John'], [A, 'Alfons']]) db.TeamMember.rows.push({ email: m, name, active: true });
  return db;
}
const einst = leseEinstellungen(settings());
const z = (t, u) => wienZeitpunkt(t, u);
const zi = (t, u) => z(t, u).toISOString();
const MO = '2027-01-11'; const DI = '2027-01-12';
const st = (db, wer, art, uhr, tag = MO, extra = {}) => stempelnAblauf(db, wer, null, { art, vorgang_id: `${wer}${art}${uhr}${tag}`, ...extra }, z(tag, uhr));
let n = 0;
const fall = async (name, fn) => { await fn(); n += 1; console.log(`ok  ${name}`); };

await fall('Arztbesuch zählt erst nach Freigabe; Sebastian sieht und entscheidet ihn nie', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00', MO, { ort: 'homeoffice' });
  assert.equal(db.Stempel.rows[0].ort, 'homeoffice');
  await st(db, C, 'arzt_start', '10:00');
  const r = await st(db, C, 'arzt_ende', '11:30');
  assert.equal(r.status, 200);
  assert.equal(r.stand.zustand, 'da');
  assert.equal(r.stand.heute.arbeitszeitMin, 120);
  assert.equal(r.stand.heute.ort, 'homeoffice');
  assert.equal(db.Zeitantrag.rows.length, 1);
  assert.equal(db.Zeitantrag.rows[0].nachher.minuten, 90);
  await st(db, C, 'gehen', '16:30');
  const id = db.Zeitantrag.rows[0].id;
  db.Setting.rows.find((s) => s.key === 'arbeitszeit_vertretung').value = JSON.stringify({ email: S, aktiv: true });
  const einstV = leseEinstellungen(db.Setting.rows);
  const fs = await freigabenListe(db, S, einstV, z(MO, '17:00'));
  assert.equal(fs.recht, 'vertretung');
  assert.equal(fs.ansehen.length + fs.unauffaellig.length, 0);
  assert.ok((await antraegeEntscheiden(db, S, { ids: [id], entscheidung: 'genehmigt' }, z(MO, '17:00'))).ergebnis[0].fehler);
  let fa = await freigabenListe(db, A, einstV, z(MO, '17:00'));
  assert.equal(fa.ansehen[0].warum, 'Ohne Zeitbestätigung');
  await nachweisAnhaengen(db, C, { ziel: 'antrag', id, uri: 'priv://x', name: 'b.pdf' });
  assert.ok((await nachweisAnhaengen(db, J, { ziel: 'antrag', id, uri: 'priv://x' })).fehler);
  fa = await freigabenListe(db, A, einstV, z(MO, '17:00'));
  assert.equal(fa.unauffaellig.length, 1);
  await antraegeEntscheiden(db, A, { ids: [id], entscheidung: 'genehmigt' }, z(MO, '17:00'));
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 510);
});

await fall('Direkt vom Arzt nach Hause, und Termin vor Arbeitsbeginn', async () => {
  const db = speicherDb();
  await arzttermin(db, C, { von: MO, ab_uhr: '08:00', vorgang_id: 't' }, z('2027-01-08', '10:00'));
  const r = await st(db, C, 'kommen', '09:15');
  assert.equal(db.Zeitantrag.rows[0].nachher.minuten, 75);
  assert.equal(r.stand.eigeneOffen, 1);
  await st(db, C, 'arzt_start', '14:00');
  await st(db, C, 'gehen', '15:00');
  assert.equal(db.Zeitantrag.rows.length, 1);
  assert.equal(db.Zeitantrag.rows[0].nachher.minuten, 135);
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 285);
});

await fall('Abgelehnter Arztbesuch zählt nicht', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00'); await st(db, C, 'arzt_start', '10:00'); await st(db, C, 'arzt_ende', '11:00'); await st(db, C, 'gehen', '12:00');
  await antraegeEntscheiden(db, A, { ids: [db.Zeitantrag.rows[0].id], entscheidung: 'abgelehnt', kommentar: 'privat' }, z(MO, '13:00'));
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 180);
});

await fall('Krank nach Hause: stempelt aus, Soll gekürzt, ab morgen abwesend, Kommen beendet', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00');
  const k = await krankmelden(db, C, { vorgang_id: 'k1', vertretung_email: J }, null, z(MO, '11:00'));
  assert.equal(k.gegangen, true);
  assert.equal((await krankmelden(db, C, { vorgang_id: 'k1' }, null, z(MO, '11:00'))).wiederholt, true);
  assert.equal(db.Tagesnachweis.rows[0].saldo_min, 0);
  assert.equal(db.FocusDay.rows[0].day, DI);
  assert.equal(db.FocusDay.rows[0].until, '2099-12-31');
  assert.equal(db.FocusDay.rows[0].vertretung_email, J);
  assert.equal((await statusAntwort(db, C, einst, { jetzt: z(DI, '09:00') })).heute.sollMin, 0);
  const r = await st(db, C, 'kommen', '08:00', '2027-01-14');
  assert.equal(r.extra.krankBeendet, true);
  assert.equal(r.stand.krank, false);
  assert.equal(r.stand.heute.sollMin, 510);
  assert.equal(db.FocusDay.rows[0].until, '2027-01-13');
  assert.equal(db.Abwesenheit.rows[0].bis, '2027-01-13');
});

await fall('Ganzer Tag krank, dann doch gekommen: Meldung zurückgezogen', async () => {
  const db = speicherDb();
  await krankmelden(db, C, { vorgang_id: 'k' }, null, z(MO, '07:00'));
  assert.equal(db.FocusDay.rows.length, 1);
  await st(db, C, 'kommen', '09:00');
  assert.equal(db.FocusDay.rows.length, 0);
  assert.equal(db.Abwesenheit.rows[0].status, 'zurueckgezogen');
});

await fall('Krank bis: Ende angeben; Kommen danach ändert nichts mehr', async () => {
  const db = speicherDb();
  const k = await krankmelden(db, C, { vorgang_id: 'k' }, null, z(MO, '07:00'));
  await krankBis(db, C, k.abwesenheit.id, DI, z(MO, '08:00'));
  assert.equal(db.FocusDay.rows[0].until, DI);
  const r = await st(db, C, 'kommen', '08:00', '2027-01-13');
  assert.equal(r.extra.krankBeendet, undefined);
  assert.equal(db.Abwesenheit.rows[0].bis, DI);
});

await fall('Urlaub: Antrag, Überschneidung, Vertretung entscheidet, FocusDay erst nach Genehmigung', async () => {
  const db = speicherDb();
  db.Arbeitszeitkonto.rows.push({ person_email: C, stand_ab: '2027-01-04', urlaub_rest: 10, urlaub_anspruch: 25, urlaubsjahr_beginn: '01-01' });
  const jetzt = z(MO, '09:00');
  const e = { art: 'urlaub', von: '2027-02-01', bis: '2027-02-07', vertretung_email: J, vorgang_id: 'u1' };
  const u = await beantragen(db, C, e, einst, jetzt);
  assert.equal(u.abwesenheit.status, 'offen');
  assert.ok((await beantragen(db, C, { ...e, vorgang_id: 'u2' }, einst, jetzt)).fehler);
  assert.ok((await beantragen(db, C, { ...e, von: '2027-01-08', vorgang_id: 'u3' }, einst, jetzt)).fehler, 'Vergangenheit');
  assert.ok((await beantragen(db, C, { ...e, von: '2027-03-06', bis: '2027-03-07', vorgang_id: 'u4' }, einst, jetzt)).fehler, 'Wochenende');
  assert.equal(db.FocusDay.rows.length, 0);
  assert.ok((await abwesenheitEntscheiden(db, S, { id: u.abwesenheit.id, entscheidung: 'genehmigt' }, jetzt)).fehler, 'Vertretung nicht aktiv');
  // Alfons ist weg → Sebastian darf; seinen eigenen Antrag nie
  db.FocusDay.rows.push({ id: 'fa', person_email: A, type: 'abwesend', day: MO, until: DI, created_by: A });
  const eigen = await beantragen(db, S, { ...e, vertretung_email: '', vorgang_id: 's1' }, einst, jetzt);
  assert.ok((await abwesenheitEntscheiden(db, S, { id: eigen.abwesenheit.id, entscheidung: 'genehmigt' }, jetzt)).fehler);
  const l = await freigabenListe(db, S, einst, jetzt);
  assert.equal(l.abwesenheiten.length, 1);
  assert.equal(l.abwesenheiten[0].tage, 5);
  assert.equal(l.abwesenheiten[0].restDanach, 5);
  assert.deepEqual(l.abwesenheiten[0].zugleich, ['Sebastian']);
  assert.equal(l.krank.length, 0);
  const g = await abwesenheitEntscheiden(db, S, { id: u.abwesenheit.id, entscheidung: 'genehmigt' }, jetzt);
  assert.equal(g.abwesenheit.entschieden_von, S);
  assert.equal(db.FocusDay.rows.filter((f) => f.person_email === C).length, 1);
  const s = await abwesenheitStand(db, C, einst, jetzt);
  assert.deepEqual([s.urlaub.geplant, s.urlaub.frei], [5, 5]);
  assert.ok(!JSON.stringify(s.kalender).includes('urlaub'), 'Kalender ohne Grund');
  await zurueckziehen(db, C, u.abwesenheit.id, jetzt);
  assert.equal(db.FocusDay.rows.filter((f) => f.person_email === C).length, 0);
});

await fall('Wartezeit: anteiliger Urlaub bis sechs Monate nach dem Eintritt, danach voll', async () => {
  const konto = { stand_ab: '2027-01-01', urlaub_rest: 21, urlaub_anspruch: 25, urlaubsjahr_beginn: '08-05', eintritt: '2026-08-05' };
  const u = (heute, abwesenheiten = [], k = konto) => urlaubsStand({ email: C, konto: k, heute, einst, abwesenheiten });
  assert.deepEqual([u('2027-01-04').frei, u('2027-01-04').wartezeitBis, u('2027-01-04').freiVoll], [4.33, '2027-02-05', 21]);
  assert.equal(u('2027-01-05').frei, 6.42);
  assert.deepEqual([u('2027-02-05').frei, u('2027-02-05').wartezeitBis], [21, null]);
  assert.equal(u('2027-08-05').frei, 46);
  const sommer = [{ art: 'urlaub', status: 'offen', von: '2027-07-05', bis: '2027-07-09' }];
  assert.deepEqual([u('2027-01-04', sommer).frei, u('2027-01-04', sommer).freiVoll], [4.33, 16]);
  assert.equal(urlaubFreiFuer(u('2027-01-04', sommer), '2027-07-05'), 16);
  assert.equal(urlaubFreiFuer(u('2027-01-04', sommer), '2027-01-18'), 4.33);
  assert.equal(u('2027-01-04', [], { ...konto, eintritt: '2020-10-20' }).frei, 21);
  assert.equal(u('2027-01-04', [], { ...konto, eintritt: undefined }).frei, 21);
  assert.equal(wartezeitEnde('2026-08-31'), '2027-02-28');
});

await fall('Zeitkonto: Tage vor dem Stichtag ziehen nichts ab', async () => {
  const spaeter = leseEinstellungen(settings().map((s) => (s.key === 'arbeitszeit_neu_ab' ? { ...s, value: '2027-01-11' } : s)));
  const konto = { stand_ab: '2027-01-01', zeitkonto_start_min: 100 };
  assert.equal(zeitkontoStand({ email: C, konto, heute: '2027-01-11', einst: spaeter }).saldoMin, 100);
  assert.equal(zeitkontoStand({ email: C, konto, heute: '2027-01-12', einst: spaeter }).saldoMin, 100 - 510);
});

await fall('Keine Freigaben für alle anderen', async () => {
  const db = speicherDb();
  assert.equal((await freigabenListe(db, J, einst, z(MO, '09:00'))).recht, null);
  assert.equal((await freigabenListe(db, S, einst, z(MO, '09:00'))).recht, null);
});

await fall('Vorsortierung: klein, belegt, groß ohne Beleg, offener Tag, häufig', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '09:00');
  const k = db.Stempel.rows[0];
  db.Arbeitstag.rows.push({ person_email: C, tag: MO, erster_aufruf_am: zi(MO, '08:05') });
  const a = await antragStellen(db, C, { ziel: 'stempel', art: 'aendern', ziel_id: k.id, tag: MO, nachher: { zeit: zi(MO, '08:00') }, grund: 'Vergessen' }, z(MO, '10:00'));
  let l = await freigabenListe(db, A, einst, z(MO, '10:00'));
  assert.equal(l.unauffaellig[0].warum, 'Tool um 08:05 geöffnet');
  assert.equal(l.unauffaellig[0].wirkungMin, 60);
  db.Arbeitstag.rows[0].erster_aufruf_am = zi(MO, '09:00');
  l = await freigabenListe(db, A, einst, z(MO, '10:00'));
  assert.equal(l.ansehen[0].warum, 'Tool erst um 09:00 geöffnet');
  for (let i = 0; i < 3; i += 1) db.Zeitantrag.rows.push({ id: `x${i}`, person_email: C, tag: MO, ziel: 'stempel', art: 'aendern', status: 'genehmigt', created_date: zi(MO, '09:00') });
  l = await freigabenListe(db, A, einst, z(MO, '10:00'));
  assert.equal(l.ansehen[0].warum, '4. Korrektur in 30 Tagen');
  assert.ok(a.antrag);
});

await fall('Gehen vergessen: am nächsten Tag Klärfall; Ablehnung gibt ihn zurück', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00');
  const s = await statusAbfrage(db, C, z(DI, '08:00'));
  assert.equal(s.zuKlaeren, 1);
  const e = db.Zeitantrag.rows[0];
  await antragStellen(db, C, { antrag_id: e.id, nachher: { zeit: zi(MO, '17:00') }, grund: 'Vergessen' }, z(DI, '08:05'));
  const l = await freigabenListe(db, A, einst, z(DI, '09:00'));
  assert.equal(l.ansehen[0].warum, 'Keine gemessene Buchung an diesem Tag');
  await antraegeEntscheiden(db, A, { ids: [e.id], entscheidung: 'abgelehnt', kommentar: 'Licht war um 15 Uhr aus' }, z(DI, '09:00'));
  assert.equal(db.Zeitantrag.rows[0].status, 'entwurf');
  assert.equal(db.Tagesnachweis.rows[0].status, 'gehen_unklar');
});

await fall('Vertretung ändert Stempel: freigegebener Arztbesuch geht zurück an den Inhaber', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00'); await st(db, C, 'arzt_start', '14:00'); await st(db, C, 'gehen', '15:00');
  await antraegeEntscheiden(db, A, { ids: [db.Zeitantrag.rows[0].id], entscheidung: 'genehmigt' }, z(MO, '15:30'));
  const g = db.Stempel.rows.find((x) => x.art === 'gehen');
  const a = await antragStellen(db, C, { ziel: 'stempel', art: 'aendern', ziel_id: g.id, tag: MO, nachher: { zeit: zi(MO, '16:00') }, grund: 'Später fertig' }, z(MO, '17:00'));
  db.Setting.rows.find((s) => s.key === 'arbeitszeit_vertretung').value = JSON.stringify({ email: S, aktiv: true });
  const r = await antraegeEntscheiden(db, S, { ids: [a.antrag.id], entscheidung: 'genehmigt' }, z(MO, '17:10'));
  assert.equal(r.ergebnis[0].status, 'genehmigt');
  const arzt = db.Zeitantrag.rows.find((x) => x.art === 'arzt');
  assert.deepEqual([arzt.status, arzt.nachher.minuten], ['offen', 120]);
});

await fall('Selbst eingetragene Planung senkt das Soll nicht, von der Führung eingetragene schon', async () => {
  const db = speicherDb();
  db.FocusDay.rows.push({ id: 'f1', person_email: C, type: 'abwesend', day: MO, until: MO, created_by: C });
  assert.equal((await statusAntwort(db, C, einst, { jetzt: z(MO, '09:00') })).heute.sollMin, 510);
  db.FocusDay.rows[0].created_by = A;
  assert.equal((await statusAntwort(db, C, einst, { jetzt: z(MO, '09:00') })).heute.sollMin, 0);
});

await fall('Zeitkonto und Urlaubskonto von Hand gerechnet', async () => {
  // Mo 11.1. +30, Di Zeitausgleich −510, Mi Urlaub 0, Do 14.1. nicht gestempelt −510, heute Fr
  const konto = { stand_ab: MO, zeitkonto_start_min: 100, urlaub_rest: 3, urlaub_anspruch: 25, urlaubsjahr_beginn: '01-01' };
  const abw = [{ art: 'zeitausgleich', status: 'genehmigt', von: DI, bis: DI }, { art: 'urlaub', status: 'genehmigt', von: '2027-01-13', bis: '2027-01-13' }];
  const k = zeitkontoStand({ email: C, konto, abwesenheiten: abw, nachweise: [{ tag: MO, status: 'abgeschlossen', arbeitszeit_min: 540 }], heute: '2027-01-15', einst });
  assert.equal(k.saldoMin, 100 + 30 - 510 - 510);
  assert.equal(urlaubsStand({ email: C, konto, abwesenheiten: abw, heute: '2027-01-15', einst }).frei, 2);
  assert.equal(urlaubsStand({ email: C, konto, abwesenheiten: abw, heute: '2028-01-03', einst }).frei, 27);
});

const nachtrag = (db, wer, paar, von, bis, jetzt, tag = MO) => antragStellen(db, wer, { ziel: 'stempel', art: 'nachtragen', tag, nachher: { paar, von: zi(tag, von), bis: zi(tag, bis) }, grund: 'Vergessen zu stempeln', vorgang_id: `${paar}${von}` }, jetzt);

await fall('Vergessene Pause, vergessener Arztbesuch und ganzer Tag je in einem Antrag', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00'); await st(db, C, 'gehen', '16:30');
  const p = await nachtrag(db, C, 'pause', '12:00', '12:30', z(MO, '17:00'));
  assert.ok(!p.fehler, p.fehler);
  assert.ok((await nachtrag(db, C, 'pause', '16:00', '17:00', z(MO, '17:30'))).fehler, 'ragt über Gehen hinaus');
  assert.ok((await nachtrag(db, C, 'block', '07:00', '09:00', z(MO, '17:30'))).fehler, 'überschneidet');
  assert.ok((await nachtrag(db, C, 'pause', '13:00', '12:50', z(MO, '17:30'))).fehler, 'bis vor von');
  await antraegeEntscheiden(db, A, { ids: [p.antrag.id], entscheidung: 'genehmigt' }, z(MO, '18:00'));
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 480);
  const a = await nachtrag(db, C, 'arzt', '10:00', '11:00', z(MO, '18:00'));
  await nachweisAnhaengen(db, C, { ziel: 'antrag', id: a.antrag.id, uri: 'priv://a', name: 'a.pdf' });
  let l = await freigabenListe(db, A, einst, z(MO, '18:10'));
  assert.equal(l.unauffaellig[0].warum, 'Zeitbestätigung liegt bei');
  await antraegeEntscheiden(db, A, { ids: [a.antrag.id], entscheidung: 'genehmigt' }, z(MO, '18:10'));
  l = await freigabenListe(db, A, einst, z(MO, '18:20'));
  assert.equal(l.unauffaellig.length + l.ansehen.length, 0, 'kein zweiter Antrag zum selben Arztbesuch');
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 480);
  // Ganzer Tag
  const b = await nachtrag(db, C, 'block', '08:00', '16:30', z('2027-01-13', '09:00'), DI);
  l = await freigabenListe(db, A, einst, z('2027-01-13', '09:10'));
  assert.equal(l.ansehen[0].warum, 'Tool an diesem Tag nicht geöffnet, keine gemessene Buchung');
  await antraegeEntscheiden(db, A, { ids: [b.antrag.id], entscheidung: 'genehmigt' }, z('2027-01-13', '10:00'));
  assert.equal(db.Tagesnachweis.rows.find((x) => x.tag === DI).arbeitszeit_min, 510);
});

await fall('Vertretung sieht einen nachgetragenen Arztbesuch nicht', async () => {
  const db = speicherDb();
  await st(db, C, 'kommen', '08:00'); await st(db, C, 'gehen', '16:30');
  const a = await nachtrag(db, C, 'arzt', '10:00', '11:00', z(MO, '17:00'));
  db.Setting.rows.find((s) => s.key === 'arbeitszeit_vertretung').value = JSON.stringify({ email: S, aktiv: true });
  const e = leseEinstellungen(db.Setting.rows);
  const l = await freigabenListe(db, S, e, z(MO, '17:00'));
  assert.equal(l.ansehen.length + l.unauffaellig.length + l.termine.length, 0);
  assert.ok((await antraegeEntscheiden(db, S, { ids: [a.antrag.id], entscheidung: 'genehmigt' }, z(MO, '17:00'))).ergebnis[0].fehler);
});

await fall('Pause, Arztbesuch und ganzen Block entfernen', async () => {
  const db = speicherDb();
  for (const [art, u] of [['kommen', '08:00'], ['pause_start', '12:00'], ['pause_ende', '12:20'], ['arzt_start', '14:00'], ['arzt_ende', '15:00'], ['gehen', '16:00']]) await st(db, C, art, u);
  const id = (art) => db.Stempel.rows.find((s) => s.art === art).id;
  const weg = async (ids) => { const r = await antragStellen(db, C, { ziel: 'stempel', art: 'loeschen', ziel_id: ids[0], tag: MO, nachher: { ids }, grund: 'Versehentlich gedrückt' }, z(MO, '17:00')); assert.ok(!r.fehler, r.fehler); await antraegeEntscheiden(db, A, { ids: [r.antrag.id], entscheidung: 'genehmigt' }, z(MO, '17:10')); return r.antrag; };
  const a = await weg([id('pause_start'), id('pause_ende')]);
  assert.equal(a.vorher.bis, zi(MO, '12:20'));
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 420);
  await weg([id('arzt_start'), id('arzt_ende')]);
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 480);
  assert.equal(db.Zeitantrag.rows.find((x) => x.art === 'arzt').status, 'zurueckgezogen');
  await weg([id('kommen'), id('gehen')]);
  assert.equal(db.Tagesnachweis.rows[0].arbeitszeit_min, 0);
});

await fall('Bestätigung nach Ablehnung nachgereicht; Termin heute im Stand; Homeoffice umstellen', async () => {
  const db = speicherDb();
  await arzttermin(db, C, { von: MO, ab_uhr: '14:00', vorgang_id: 't' }, z('2027-01-08', '10:00'));
  assert.equal((await freigabenListe(db, A, einst, z(MO, '07:00'))).termine.length, 1);
  const k = await st(db, C, 'kommen', '08:00');
  assert.equal(k.stand.arztHeute, '14:00');
  assert.equal((await ortSetzen(db, C, 'homeoffice', z(MO, '09:00'))).heute.ort, 'homeoffice');
  await st(db, C, 'arzt_start', '14:00');
  const e = await st(db, C, 'arzt_ende', '15:00');
  assert.equal(e.stand.arztHeute, null);
  const id = db.Zeitantrag.rows[0].id;
  await antraegeEntscheiden(db, A, { ids: [id], entscheidung: 'abgelehnt', kommentar: 'Bestätigung fehlt' }, z(MO, '16:00'));
  await nachweisAnhaengen(db, C, { ziel: 'antrag', id, uri: 'priv://x', name: 'b.pdf' });
  assert.equal(db.Zeitantrag.rows[0].status, 'offen');
});

console.log(`\n${n} Fälle bestanden`);
