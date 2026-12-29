import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { meinStand, bestaetigen, widersprechen, liste, speichern, anfordern, anforderungZurueck } from '../../shared/mitarbeiterdaten.js';

// Mitarbeiterdaten und Übernahmestand.
//   Für die angemeldete Person, immer nur die eigenen Daten:
//   { aktion: 'stand' }
//   { aktion: 'bestaetigen', fassung, personio_geprueft }
//   { aktion: 'widersprechen', fassung, personio_geprueft, text }
//   Nur für den Inhaber (Konto-Rolle admin):
//   { aktion: 'liste' }
//   { aktion: 'speichern', person_email, fassung, werte, plan_ab, grund, hinweis, antwort }
//   { aktion: 'anfordern', emails, bis }
//   { aktion: 'anforderung_zurueck', person_email }
// Ablauf und Prüffälle: base44/shared/mitarbeiterdaten.js, tests/mitarbeiterdaten.test.mjs
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const [user, e] = await Promise.all([base44.auth.me().catch(() => null), req.json().catch(() => ({}))]);
    if (!user?.email) return Response.json({ fehler: 'Nicht angemeldet' }, { status: 401 });
    const email = String(user.email).toLowerCase();
    const db = base44.asServiceRole.entities;
    const eigene = { stand: () => meinStand(db, email), bestaetigen: () => bestaetigen(db, email, e), widersprechen: () => widersprechen(db, email, e) };
    const inhaber = {
      liste: () => liste(db), speichern: () => speichern(db, email, e),
      anfordern: () => anfordern(db, email, e), anforderung_zurueck: () => anforderungZurueck(db, email, e),
    };
    const aktion = String(e?.aktion || '');
    if (Object.hasOwn(inhaber, aktion) && user.role !== 'admin') return Response.json({ fehler: 'Keine Berechtigung' }, { status: 403 });
    const tun = Object.hasOwn(eigene, aktion) ? eigene[aktion] : Object.hasOwn(inhaber, aktion) ? inhaber[aktion] : null;
    if (!tun) return Response.json({ fehler: 'Unbekannte Aktion' }, { status: 400 });
    const r = await tun();
    return Response.json(r, { status: r.fehler ? 422 : 200 });
  } catch (error) {
    return Response.json({ fehler: error?.message || String(error) }, { status: 500 });
  }
}
