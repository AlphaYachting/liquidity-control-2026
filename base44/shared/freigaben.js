// Freigaben zur Arbeitszeit: alles Offene sammeln und vorsortieren (rein lesend).
// „Unauffällig“ heißt nur: Der Server hat einen Beleg oder die Änderung ist klein. Entschieden wird immer
// von einem Menschen; die Sammelfreigabe ist dieselbe Entscheidung mit einem Klick.
import { wienTag, wienUhr, plusTage, spieleAb, bloeckeUndPausen, minZwischen, darfEntscheiden, arbeitstageZwischen, urlaubsStand, urlaubFreiFuer } from './arbeitszeitKern.js';
import { ladeStempel, ladeBuchungen, freigabeRechtVon, inhaberAbwesend } from './arbeitszeitDaten.js';
import { stempelNachAntrag } from './arbeitszeitAntraege.js';

export const KLEIN_MIN = 30;
export const HAEUFIG_AB = 4; // so viele Korrekturen in 30 Tagen fallen auf
const NAH_MIN = 15;
const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 60000);
// Arbeitszeit aus Stempeln; ein noch offener Block zählt bis jetzt (vorher wie nachher gleich gerechnet)
function zeitAus(stempel, jetztIso) {
  const { bloecke, pausen, arzt } = bloeckeUndPausen(spieleAb(stempel).wirksam, jetztIso);
  const summe = (l) => l.reduce((x, b) => x + minZwischen(b.von, b.bis), 0);
  return summe(bloecke) - summe(pausen) - summe(arzt);
}
const mail = (v) => String(v || '').toLowerCase();

// Einstufung eines Antrags. Ergebnis: { unauffaellig, warum, wirkungMin }
export function stufeEin(antrag, { stempel = [], buchungen = [], ersterAufruf = null, anzahl30 = 0, jetztIso = new Date().toISOString() } = {}) {
  const n = antrag.nachher || {};
  if (antrag.art === 'arzt' || n.paar === 'arzt') {
    const min = n.paar ? minZwischen(n.von, n.bis) : Number(n.minuten) || 0;
    if (!antrag.nachweis_uri) return { unauffaellig: false, warum: 'Ohne Zeitbestätigung', wirkungMin: min };
    if (min > 180) return { unauffaellig: false, warum: 'Mit Zeitbestätigung, aber länger als 3 Stunden', wirkungMin: min };
    return { unauffaellig: true, warum: 'Zeitbestätigung liegt bei', wirkungMin: min };
  }
  const autoGehen = antrag.art === 'gehen_angeben'
    ? stempel.find((s) => s.vorgang_id === `auto:${String(antrag.vorgang_id || '').replace(/^gehen:/, '')}` && (s.status || 'gueltig') === 'gueltig') : null;
  const neu = stempelNachAntrag(stempel, { ...antrag, _autoGehenId: autoGehen?.id });
  const wirkungMin = spieleAb(neu).konflikte.length ? null : zeitAus(neu, jetztIso) - zeitAus(stempel, jetztIso);
  const auff = (warum) => ({ unauffaellig: false, warum, wirkungMin });
  const ok = (warum) => ({ unauffaellig: true, warum, wirkungMin });

  if (wirkungMin === null) return auff('Passt nicht mehr zu den Stempeln des Tages');
  if (anzahl30 >= HAEUFIG_AB) return auff(`${anzahl30}. Korrektur in 30 Tagen`);
  if (antrag.art === 'gehen_angeben') {
    const letzte = buchungen.filter((b) => b.laufende_id && b.source !== 'korrigiert' && b.ended_at).map((b) => b.ended_at).sort().pop();
    if (letzte && n.zeit && diff(n.zeit, letzte) <= NAH_MIN) return ok(`Passt zur letzten gemessenen Buchung bis ${wienUhr(letzte)}`);
    return auff(letzte ? `Letzte gemessene Buchung endet um ${wienUhr(letzte)}` : 'Keine gemessene Buchung an diesem Tag');
  }
  if (wirkungMin <= 0) return ok('Verlängert die Arbeitszeit nicht');
  if (n.paar === 'block') {
    const letzte = buchungen.filter((b) => b.laufende_id && b.source !== 'korrigiert' && b.ended_at).map((b) => b.ended_at).sort().pop();
    if (ersterAufruf && letzte && diff(ersterAufruf, n.von) <= NAH_MIN && diff(n.bis, letzte) <= NAH_MIN) return ok(`Tool um ${wienUhr(ersterAufruf)} geöffnet, letzte gemessene Buchung bis ${wienUhr(letzte)}`);
    return auff(`${ersterAufruf ? `Tool um ${wienUhr(ersterAufruf)} geöffnet` : 'Tool an diesem Tag nicht geöffnet'}, ${letzte ? `letzte gemessene Buchung bis ${wienUhr(letzte)}` : 'keine gemessene Buchung'}`);
  }
  const art = antrag.vorher?.art || n.art;
  if (art === 'kommen' && ersterAufruf && n.zeit) {
    if (diff(ersterAufruf, n.zeit) <= NAH_MIN) return ok(`Tool um ${wienUhr(ersterAufruf)} geöffnet`);
    if (wirkungMin > KLEIN_MIN) return auff(`Tool erst um ${wienUhr(ersterAufruf)} geöffnet`);
  }
  if (wirkungMin <= KLEIN_MIN) return ok(`Höchstens ${KLEIN_MIN} Minuten Unterschied`);
  return auff('Mehr als 30 Minuten, kein Beleg im System');
}

export async function freigabenListe(db, wer, einst, jetzt = new Date()) {
  const heute = wienTag(jetzt);
  const recht = await freigabeRechtVon(db, wer, einst, heute);
  if (!recht) return { recht: null };
  const seit = plusTage(heute, -30);
  const [antraege, abwesend, team, konten, chefWeg] = await Promise.all([
    db.Zeitantrag.filter({ tag: { $gte: plusTage(heute, -120) } }, '-created_date', 500).catch(() => []),
    db.Abwesenheit.filter({}, '-von', 1000).catch(() => []),
    db.TeamMember.filter({}, 'name', 200).catch(() => []),
    db.Arbeitszeitkonto.filter({}, '-stand_ab', 200).catch(() => []),
    inhaberAbwesend(db, heute),
  ]);
  const name = Object.fromEntries(team.map((m) => [mail(m.email), m.name]));
  const wie = (x) => ({ ...x, person_name: name[mail(x.person_email)] || x.person_email });
  const sicht = (x) => darfEntscheiden(recht, wer, x);
  const offen = antraege.filter((a) => a.status === 'offen' && sicht(a)).sort((a, b) => a.tag.localeCompare(b.tag));

  // Belege je Person und Tag nur einmal laden
  const lage = new Map();
  const ladeTag = (email, tag) => {
    const k = `${email}|${tag}`;
    if (!lage.has(k)) {
      lage.set(k, Promise.all([
        ladeStempel(db, email, tag), ladeBuchungen(db, email, tag),
        db.Arbeitstag.filter({ person_email: email, tag }, 'erster_aufruf_am', 1).catch(() => []),
      ]).then(([stempel, buchungen, at]) => ({ stempel, buchungen, ersterAufruf: at[0]?.erster_aufruf_am || null })));
    }
    return lage.get(k);
  };
  const korrektur = (a) => a.ziel === 'stempel' && a.art !== 'arzt' && !['entwurf', 'zurueckgezogen'].includes(a.status);
  const zeiten = await Promise.all(offen.map(async (a) => {
    const l = await ladeTag(a.person_email, a.tag);
    const anzahl30 = antraege.filter((x) => korrektur(x) && x.person_email === a.person_email && String(x.created_date).slice(0, 10) >= seit).length;
    return { ...wie(a), ...stufeEin(a, { ...l, anzahl30, jetztIso: jetzt.toISOString() }) };
  }));

  // Urlaub, Zeitausgleich, Freistellung: mit Reststand und wer sonst noch weg ist
  const gilt = abwesend.filter((a) => a.art !== 'arzt' && ['offen', 'genehmigt', 'gemeldet'].includes(a.status));
  const antraegeAbw = abwesend.filter((a) => a.status === 'offen' && sicht(a)).map((a) => {
    const email = a.person_email;
    const konto = konten.find((k) => k.person_email === email) || null;
    const u = a.art === 'urlaub' ? urlaubsStand({ email, konto, abwesenheiten: abwesend.filter((x) => x.person_email === email), heute, einst }) : null;
    return {
      ...wie(a),
      tage: arbeitstageZwischen(email, a.von, a.bis, einst),
      restDanach: u ? urlaubFreiFuer(u, a.von) : null,
      vertretung_name: a.vertretung_email ? name[mail(a.vertretung_email)] || a.vertretung_email : null,
      zugleich: [...new Set(gilt.filter((x) => x.person_email !== email && x.von <= a.bis && (x.bis || '9999-12-31') >= a.von).map((x) => name[mail(x.person_email)] || x.person_email))],
    };
  }).sort((a, b) => a.von.localeCompare(b.von));

  const krank = recht === 'voll'
    ? abwesend.filter((a) => a.art === 'krank' && a.status === 'gemeldet' && (a.bis || '9999-12-31') >= plusTage(heute, -7)).map(wie) : [];
  // Eingetragene Arzttermine ab heute — zur Kenntnis, damit niemand gesucht wird
  const termine = recht === 'voll'
    ? abwesend.filter((a) => a.art === 'arzt' && a.status === 'gemeldet' && a.von >= heute).map(wie).sort((a, b) => a.von.localeCompare(b.von)) : [];
  const grenze = new Date(jetzt.getTime() - 14 * 86400000).toISOString();
  const zuletzt = [...antraege.map((a) => ({ ...a, _t: 'zeit' })), ...abwesend.map((a) => ({ ...a, _t: 'abwesenheit' }))]
    .filter((a) => ['genehmigt', 'abgelehnt'].includes(a.status) && a.entschieden_am >= grenze && a.art !== 'ende_angeben' && sicht(a))
    .sort((a, b) => String(b.entschieden_am).localeCompare(String(a.entschieden_am))).slice(0, 15)
    .map((a) => ({ ...wie(a), entschieden_name: name[mail(a.entschieden_von)] || a.entschieden_von }));

  return {
    recht,
    unauffaellig: zeiten.filter((a) => a.unauffaellig),
    ansehen: zeiten.filter((a) => !a.unauffaellig),
    abwesenheiten: antraegeAbw,
    krank,
    termine,
    // Widersprüche zum Übernahmestand beantwortet nur der Inhaber
    widersprueche: recht === 'voll' ? konten.filter((k) => k.bestaetigung === 'einspruch').map((k) => ({ ...wie({ person_email: k.person_email }), text: k.einspruch_text, am: k.einspruch_am })) : [],
    zuletzt,
    vertretung: einst.vertretung?.email ? {
      email: einst.vertretung.email, name: name[einst.vertretung.email] || einst.vertretung.email,
      vonHand: einst.vertretung.aktiv, aktiv: einst.vertretung.aktiv || chefWeg,
    } : null,
  };
}

