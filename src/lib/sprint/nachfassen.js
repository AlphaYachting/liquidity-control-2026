import { workdaysBetween } from '@/lib/sprint/deadlines';

// NACHFASSEN (28.12.2026): Wartet eine Aufgabe fünf Arbeitstage auf jemanden, erscheint sie in
// „Mein Tag“ wieder. „Nachgefasst“ setzt die Frist neu. Es wird nie etwas automatisch verschickt.
export const NACHFASSEN_ARBEITSTAGE = 5;

export const WARTET_AUF_LABEL = { kunde: 'Kunde', intern: 'intern', lieferant: 'Lieferant' };

export const wartetSeit = (t) => String(t.wartet_seit || t.last_status_change || t.created_date || '').slice(0, 10);
const fristAb = (t) => [wartetSeit(t), String(t.nachgefasst_am || '').slice(0, 10)].filter(Boolean).sort().pop() || '';

// Nur mit Angabe „auf wen“ — ohne sie ist unklar, bei wem nachzufassen wäre.
export const istNachzufassen = (t, heute) => t.status === 'wartet' && !!t.wartet_auf
  && !!fristAb(t) && workdaysBetween(fristAb(t), heute) >= NACHFASSEN_ARBEITSTAGE;

// Eine Erinnerung je Projekt und Ansprechpartner statt zehn einzelner
export function gruppiereNachfassen(tickets) {
  const map = new Map();
  tickets.forEach((t) => {
    const key = `${t.project_id}|${t.wartet_auf}`;
    if (!map.has(key)) map.set(key, { key, projectId: t.project_id, auf: t.wartet_auf, tickets: [] });
    map.get(key).tickets.push(t);
  });
  return [...map.values()]
    .map((g) => ({ ...g, seit: g.tickets.map(wartetSeit).sort()[0] }))
    .sort((a, b) => a.seit.localeCompare(b.seit));
}

// Interne Adressen stehen bei einigen Kunden als Platzhalter — nie als Empfänger vorschlagen
const extern = (m) => (/@/.test(m || '') && !/@rittler\.co$/i.test(m) ? m : '');

export function nachfassEntwurf({ gruppe, project, client, absender }) {
  const punkte = gruppe.tickets.map((t) => `- ${t.wartet_worauf ? `${t.title}: ${t.wartet_worauf}` : t.title}`).join('\n');
  const eins = gruppe.tickets.length === 1;
  return {
    an: extern(client?.contact_email),
    betreff: `${project?.title || 'Ihr Projekt'}: kurze Rückfrage`,
    text: `Guten Tag,\n\nbei „${project?.title || 'Ihrem Projekt'}“ warten wir noch auf Ihre Rückmeldung zu ${eins ? 'folgendem Punkt' : 'folgenden Punkten'}:\n\n${punkte}\n\nSobald wir das haben, arbeiten wir weiter. Bis wann können wir damit rechnen? Wenn etwas unklar ist, klären wir es gern kurz am Telefon.\n\nFreundliche Grüße\n${absender || ''}`.trim(),
  };
}
