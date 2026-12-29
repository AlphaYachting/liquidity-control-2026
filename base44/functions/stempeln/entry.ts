import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { stempelnAblauf, statusAbfrage, ortSetzen } from '../../shared/arbeitszeitDaten.js';

// Kommen, Pause, Arztbesuch, Gehen — immer für die angemeldete Person, immer zur Serverzeit.
// Eingabe: { art: 'kommen'|'pause_start'|'pause_ende'|'arzt_start'|'arzt_ende'|'gehen', ort? ('homeoffice' bei kommen), vorgang_id, erwartet?, notiz? }
//   vorgang_id — vom Browser je Knopfdruck erzeugt; derselbe Vorgang wird nur einmal gestempelt
//   erwartet   — Zustand, den der Browser angezeigt hat; weicht er ab, wird nichts gestempelt (409)
//   notiz      — Beschreibung für einen dabei gestoppten Timer
// { ort_setzen: 'homeoffice'|'buero' } vermerkt nur den Ort des laufenden Tages.
// { nur_stand: true } liefert nur den Stand (wie arbeitszeitStatus). Der Browser fragt den Stand
// über DIESE Funktion ab, damit sie durch die minütliche Abfrage warm bleibt und der Knopfdruck
// keinen Kaltstart abwartet.
// Antwort: der neue Stand (wie arbeitszeitStatus) plus ok/fehler/gebucht — im Speicher berechnet,
// ohne zweites Laden. Ablauf und Prüffälle: base44/shared/arbeitszeitDaten.js (stempelnAblauf),
// tests/arbeitszeitAblauf.test.mjs.
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const [user, eingabe] = await Promise.all([base44.auth.me().catch(() => null), req.json().catch(() => ({}))]);
    if (!user?.email) return Response.json({ fehler: 'Nicht angemeldet' }, { status: 401 });
    const email = String(user.email).toLowerCase();
    const db = base44.asServiceRole.entities;
    if (eingabe?.ort_setzen) return Response.json(await ortSetzen(db, email, eingabe.ort_setzen));
    if (eingabe?.nur_stand) return Response.json(await statusAbfrage(db, email));

    const { status, extra, stand, ohneStand } = await stempelnAblauf(db, email, null, eingabe || {});
    return Response.json(ohneStand ? extra : { ...stand, ...extra }, { status });
  } catch (error) {
    return Response.json({ fehler: error?.message || String(error) }, { status: 500 });
  }
}
