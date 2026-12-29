import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { wienTag, modusFuer } from '../../shared/arbeitszeitKern.js';
import { ladeEinstellungen } from '../../shared/arbeitszeitDaten.js';
import { antragStellen, antragZurueckziehen, antraegeEntscheiden } from '../../shared/arbeitszeitAntraege.js';
import { freigabenListe } from '../../shared/freigaben.js';

// Anträge zur Anwesenheit (Kommen, Pause, Arztbesuch, Gehen). Projektbuchungen laufen weiterhin direkt
// über „Meine Zeiten“ — hier geht es nur um Stempel und die Klärfälle der Automatik.
//   { aktion: 'liste' }         — eigene Anträge und Klärfälle
//   { aktion: 'stellen', antrag_id? | ziel: 'stempel', art, ziel_id?, tag, nachher, grund, vorgang_id }
//   { aktion: 'zurueckziehen', antrag_id }
//   { aktion: 'freigaben' }     — alles Offene, vorsortiert; nur Inhaber und aktive Vertretung
//   { aktion: 'entscheiden', ids, entscheidung: 'genehmigt'|'abgelehnt', kommentar } — ebenso
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const [user, eingabe] = await Promise.all([base44.auth.me().catch(() => null), req.json().catch(() => ({}))]);
    if (!user?.email) return Response.json({ fehler: 'Nicht angemeldet' }, { status: 401 });
    const email = String(user.email).toLowerCase();
    const db = base44.asServiceRole.entities;
    const aktion = eingabe?.aktion;

    if (aktion === 'liste') {
      const eigene = await db.Zeitantrag.filter({ person_email: email }, '-created_date', 100).catch(() => []);
      return Response.json({ eigene });
    }

    if (aktion === 'freigaben') {
      return Response.json(await freigabenListe(db, email, await ladeEinstellungen(db)));
    }

    if (aktion === 'stellen') {
      const einst = await ladeEinstellungen(db);
      const tag = String(eingabe.tag || '') || wienTag(new Date());
      const modus = modusFuer(email, tag, einst);
      if (!modus.neu) return Response.json({ fehler: 'Für diesen Tag gilt die Anwesenheitserfassung noch nicht' }, { status: 409 });
      const r = await antragStellen(db, email, eingabe, new Date(), { stempelt: modus.stempelt });
      return Response.json(r, { status: r.fehler ? 422 : 200 });
    }

    if (aktion === 'zurueckziehen') {
      const r = await antragZurueckziehen(db, email, eingabe.antrag_id);
      return Response.json(r, { status: r.fehler ? 422 : 200 });
    }

    if (aktion === 'entscheiden') {
      const r = await antraegeEntscheiden(db, email, eingabe);
      return Response.json(r, { status: r.fehler ? 403 : 200 });
    }

    return Response.json({ fehler: 'Unbekannte Aktion' }, { status: 400 });
  } catch (error) {
    return Response.json({ fehler: error?.message || String(error) }, { status: 500 });
  }
}
