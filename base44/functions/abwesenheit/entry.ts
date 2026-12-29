import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { wienTag, modusFuer } from '../../shared/arbeitszeitKern.js';
import { ladeEinstellungen } from '../../shared/arbeitszeitDaten.js';
import {
  abwesenheitStand, beantragen, krankmelden, arzttermin, zurueckziehen, krankBis, nachweisAnhaengen, abwesenheitEntscheiden,
} from '../../shared/abwesenheiten.js';

// Urlaub, Zeitausgleich, Krankenstand, Freistellung, Arzttermin — immer für die angemeldete Person.
//   { aktion: 'stand' }                                   — Konten, eigene Einträge, Kalender (ohne Grund)
//   { aktion: 'beantragen', art, von, bis, vertretung_email?, anlass?, vorgang_id }
//   { aktion: 'krank', bis?, vertretung_email?, notiz?, vorgang_id } — gilt sofort, stempelt bei Bedarf aus
//   { aktion: 'krank_bis', id, bis }
//   { aktion: 'arzttermin', von, ab_uhr, bis_uhr?, vorgang_id }
//   { aktion: 'zurueckziehen', id }
//   { aktion: 'nachweis', ziel: 'abwesenheit'|'antrag', id, uri, name }
//   { aktion: 'entscheiden', id, entscheidung, kommentar }  — nur Inhaber und aktive Vertretung
// Ablauf und Prüffälle: base44/shared/abwesenheiten.js, tests/abwesenheiten.test.mjs
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const [user, e] = await Promise.all([base44.auth.me().catch(() => null), req.json().catch(() => ({}))]);
    if (!user?.email) return Response.json({ fehler: 'Nicht angemeldet' }, { status: 401 });
    const email = String(user.email).toLowerCase();
    const db = base44.asServiceRole.entities;
    const aktion = e?.aktion;

    if (aktion === 'entscheiden') {
      const r = await abwesenheitEntscheiden(db, email, e);
      return Response.json(r, { status: r.fehler ? 422 : 200 });
    }

    const einst = await ladeEinstellungen(db);
    if (!modusFuer(email, wienTag(new Date()), einst).neu) return Response.json({ fehler: 'nicht_aktiv' }, { status: 409 });
    if (aktion === 'stand') return Response.json(await abwesenheitStand(db, email, einst));

    let r = null;
    if (aktion === 'beantragen') r = await beantragen(db, email, e, einst);
    else if (aktion === 'krank') r = await krankmelden(db, email, e, einst);
    else if (aktion === 'krank_bis') r = await krankBis(db, email, e.id, e.bis);
    else if (aktion === 'arzttermin') r = await arzttermin(db, email, e);
    else if (aktion === 'zurueckziehen') r = await zurueckziehen(db, email, e.id);
    else if (aktion === 'nachweis') r = await nachweisAnhaengen(db, email, e);
    if (!r) return Response.json({ fehler: 'Unbekannte Aktion' }, { status: 400 });
    return Response.json(r, { status: r.fehler ? 422 : 200 });
  } catch (error) {
    return Response.json({ fehler: error?.message || String(error) }, { status: 500 });
  }
}
