import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { queryClientInstance } from '@/lib/query-client';
import { todayIso } from '@/components/sprint/sprintConfig';
import { plusTage } from '@/lib/arbeitszeit/kalender';
import { normMail } from '@/lib/sprint/zustaendige';

// ABWESENHEIT MIT VERTRETUNG (28.12.2026)
// Ein Datensatz FocusDay (type 'abwesend') je Zeitraum: day = von, until = bis, vertretung_email.
// Die Vertretung sieht fällige Aufgaben, Routinen und Post der abwesenden Person in „Mein Tag“.
// Zuständigkeiten an Tickets und Mails ändern sich NICHT — danach läuft alles normal weiter.
// Der Grund der Abwesenheit wird bewusst nicht erfasst.
export const BIS_AUF_WEITERES = '2099-12-31';
const KEY_ALLE = ['abwesenheiten'];
const KEY_VERTRETUNG = ['vertretungen'];

const laeuftAm = (f, tag) => f.day <= tag && (f.until || f.day) >= tag;

// Wen vertrete ich heute? → [{ id, person_email, day, until }]
export function useVertretungen(email) {
  const heute = todayIso();
  const { data = [] } = useQuery({
    queryKey: [...KEY_VERTRETUNG, normMail(email), heute],
    enabled: !!email,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const rows = await base44.entities.FocusDay.filter(
        { type: 'abwesend', vertretung_email: normMail(email), day: { $lte: heute } }, '-day', 200,
      );
      const je = new Map();
      rows.filter((f) => laeuftAm(f, heute)).forEach((f) => { if (!je.has(normMail(f.person_email))) je.set(normMail(f.person_email), f); });
      return [...je.values()];
    },
  });
  return data;
}

// Laufende und kommende Abwesenheiten (eine Person oder alle)
export function useAbwesenheiten({ email = null, enabled = true } = {}) {
  const heute = todayIso();
  return useQuery({
    queryKey: [...KEY_ALLE, email || 'alle', heute],
    enabled,
    queryFn: async () => {
      const rows = await base44.entities.FocusDay.filter(
        { type: 'abwesend', ...(email ? { person_email: email } : {}) }, '-day', 500,
      );
      return rows.filter((f) => (f.until || f.day) >= heute).sort((a, b) => a.day.localeCompare(b.day));
    },
  });
}

function neuLaden() {
  [KEY_ALLE, KEY_VERTRETUNG, ['vertretungAufgaben'], ['zeitEigeneFocusDays'], ['offeneTage'], ['zeitenSeite'], ['sprintHeute']]
    .forEach((queryKey) => queryClientInstance.invalidateQueries({ queryKey }));
}

export async function abwesenheitSpeichern({ person, von, bis, vertretung }) {
  if (!person || !von) throw new Error('Person und Beginn fehlen.');
  const ende = bis || BIS_AUF_WEITERES;
  if (ende < von) throw new Error('„Bis“ liegt vor „von“.');
  if (vertretung && normMail(vertretung) === normMail(person)) throw new Error('Die Vertretung muss eine andere Person sein.');
  const vorhandene = await base44.entities.FocusDay.filter({ type: 'abwesend', person_email: person }, '-day', 200);
  const kollision = vorhandene.find((f) => f.day <= ende && (f.until || f.day) >= von);
  if (kollision) throw new Error('In diesem Zeitraum ist schon eine Abwesenheit eingetragen — bitte zuerst beenden.');
  await base44.entities.FocusDay.create({
    person_email: person,
    day: von,
    until: ende,
    type: 'abwesend',
    ...(vertretung ? { vertretung_email: normMail(vertretung) } : {}),
  });
  neuLaden();
}

// Beenden: noch nicht begonnen → löschen, sonst endet sie gestern (heute ist die Person wieder da).
export async function abwesenheitBeenden(f) {
  const heute = todayIso();
  if (f.day >= heute) await base44.entities.FocusDay.delete(f.id);
  else await base44.entities.FocusDay.update(f.id, { until: plusTage(heute, -1) });
  neuLaden();
}
