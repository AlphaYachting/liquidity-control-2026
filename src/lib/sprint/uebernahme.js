import { base44 } from '@/api/base44Client';
import { ohneArchiv, PROJEKT_LAUFEND } from '@/lib/sprint/aktivFilter';
import { ticketBereinigen } from '@/lib/sprint/ticketBereinigen';
import { zustaendigeAendern, zustaendigeVon, zugewiesenAnFilter } from '@/lib/sprint/zustaendige';
import { ticketStatusSetzen, naechsterTermin } from '@/lib/sprint/routine';

// Einmalige Übernahme der Alttickets: jede Person bestätigt, was wirklich bei ihr liegt.
// Zur Übernahme gehört alles, was vor dem Live-Gang angelegt wurde (Montag 05.10.2026, 00:00 Wien).
export const UEBERNAHME_BIS = '2026-10-04T22:00:00';

export const ANTWORTEN = [
  { wert: 'offen', label: 'Meins · nicht begonnen' },
  { wert: 'in_arbeit', label: 'Meins · in Arbeit' },
  { wert: 'wartet', label: 'Wartet auf Feedback' },
  { wert: 'erledigt', label: 'Schon erledigt' },
  { wert: 'zurueck', label: 'Gehört nicht zu mir' },
  { wert: 'entfaellt', label: 'Gibt es nicht mehr' },
];
export const ANTWORT_LABEL = Object.fromEntries(ANTWORTEN.map((a) => [a.wert, a.label]));
export const WARTET_AUF = [
  { wert: 'kunde', label: 'Kunde' },
  { wert: 'intern', label: 'Kollege intern' },
  { wert: 'lieferant', label: 'Lieferant' },
];

export const UEBERNAHME_KEY = (email) => ['uebernahme', email];
export const UEBERNAHME_TEAM_KEY = ['uebernahmeTeam'];

const gleich = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();

// Routinen und alles nach dem Live-Gang Angelegte gehören nicht zur Übernahme.
export const imUmfang = (t) => !t.archiviert && !t.rhythmus && String(t.created_date || '') < UEBERNAHME_BIS;
export const istBestaetigt = (t) => !!t.uebernahme_am;
export const brauchtAntwort = (t) => imUmfang(t) && t.status !== 'erledigt' && !istBestaetigt(t);

// Herkunft eines importierten Tickets aus der Importzeile der Beschreibung lesen:
// „Import aus aWork „Projekt“ · Liste: X · Status dort: Y · ursprünglich zugewiesen: A, B“
export function herkunft(ticket) {
  const d = ticket.description || '';
  const i = d.indexOf('Import aus aWork');
  if (i < 0) return { importiert: false, text: d.trim(), liste: '', statusDort: '', zugewiesen: [] };
  const teile = d.slice(i).split('\n')[0].split(' · ');
  const teil = (name) => {
    const s = teile.find((x) => x.trim().startsWith(name));
    return s ? s.trim().slice(name.length).trim() : '';
  };
  return {
    importiert: true,
    text: d.slice(0, i).trim(),
    liste: teil('Liste:'),
    statusDort: teil('Status dort:'),
    zugewiesen: teil('ursprünglich zugewiesen:').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

// Geerbt ist ein Ticket nur, wenn der Import ausdrücklich andere Personen als ursprünglich
// zugewiesen nennt (ausgeschiedene Kolleg:innen). Ohne diese Angabe gilt es als eigenes.
export function warSchonMeins(ticket, name) {
  const h = herkunft(ticket);
  if (!h.importiert || !h.zugewiesen.length) return true;
  const n = (name || '').trim().toLowerCase();
  if (!n) return false;
  // Schreibweisen aus aWork weichen ab („Gehard“ statt „Gerhard“) — der Nachname entscheidet mit.
  const nachname = n.split(/\s+/).pop();
  return h.zugewiesen.some((z) => {
    const zl = z.toLowerCase();
    return zl === n || zl.split(/\s+/).pop() === nachname;
  });
}

// Vorschlag für die Antwort: der Stand, mit dem das Ticket aus aWork gekommen ist.
export const vorschlag = (ticket) => (['offen', 'in_arbeit', 'wartet'].includes(ticket.status) ? ticket.status : null);

// Meine Übernahme: was mir zugeteilt ist, plus was ich schon beantwortet habe (auch Zurückgegebenes).
export async function ladeMeineUebernahme(email) {
  const [zugeteilt, beantwortet, projekte, members] = await Promise.all([
    base44.entities.Ticket.filter(ohneArchiv({ ...zugewiesenAnFilter(email), status: { $ne: 'erledigt' } }), 'order', 2000),
    base44.entities.Ticket.filter(ohneArchiv({ uebernahme_von: email }), 'order', 2000),
    base44.entities.Project.filter(PROJEKT_LAUFEND, 'title', 500),
    base44.entities.TeamMember.filter({ active: { $ne: false } }, 'name', 200),
  ]);
  const projektById = Object.fromEntries(projekte.map((p) => [p.id, p]));
  const nachId = new Map();
  [...zugeteilt, ...beantwortet.filter(istBestaetigt)].forEach((t) => {
    if (imUmfang(t) && projektById[t.project_id]) nachId.set(t.id, t);
  });
  const tickets = [...nachId.values()];
  const clientIds = [...new Set(tickets.map((t) => projektById[t.project_id]?.client_id).filter(Boolean))];
  const clients = clientIds.length
    ? await base44.entities.Client.filter({ id: { $in: clientIds.slice(0, 200) } }, 'name', 500)
    : [];
  return { tickets, projekte, clients, members };
}

// Eine Antwort speichern. Gibt das geänderte Ticket zurück.
// darfArchivieren: Projektverantwortliche und Führung archivieren „Gibt es nicht mehr" sofort,
// bei allen anderen bleibt es ein Vorschlag an den Projektverantwortlichen.
export async function antworte(ticket, wert, { email, darfArchivieren = false } = {}) {
  const jetzt = new Date().toISOString();
  const patch = { uebernahme_antwort: wert, uebernahme_am: jetzt, uebernahme_von: email };

  if (['offen', 'in_arbeit', 'wartet', 'erledigt'].includes(wert)) {
    // Routinen: Status über ticketStatusSetzen, damit die Folgeinstanz entsteht (29.10.2026)
    const routineStatus = !!ticket.rhythmus && ticket.status !== wert;
    if (ticket.status !== wert && !routineStatus) { patch.status = wert; patch.last_status_change = jetzt; }
    if (wert === 'wartet' && !ticket.wartet_auf) patch.wartet_auf = 'kunde';
    // Wer antwortet, wird zuständig — hinzugefügt, nicht an Stelle der anderen
    const mit = await zustaendigeAendern(ticket.id, { dazu: email });
    await base44.entities.Ticket.update(ticket.id, patch);
    if (routineStatus) {
      const heute = jetzt.slice(0, 10);
      await ticketStatusSetzen(
        { ...ticket, assignee_email: mit.assignee_email, assignee_emails: mit.assignee_emails },
        wert,
        {
          folgetermin: wert === 'erledigt' ? naechsterTermin(ticket, heute) : undefined,
          wartet: { auf: ticket.wartet_auf || 'kunde', worauf: ticket.wartet_worauf || '' },
        },
      );
      patch.status = wert;
      patch.last_status_change = jetzt;
    }
    return { ...ticket, ...patch, assignee_email: mit.assignee_email, assignee_emails: mit.assignee_emails };
  }

  if (wert === 'zurueck') {
    // Zurück: nur die eigene Person geht vom Ticket. Bleibt niemand übrig, liegt es im Topf
    // und der Projektverantwortliche verteilt neu.
    let ohneMich = null;
    try { ohneMich = await zustaendigeAendern(ticket.id, { weg: email }); } catch (_) { /* Antwort trotzdem speichern */ }
    await base44.entities.Ticket.update(ticket.id, patch);
    return ohneMich
      ? { ...ticket, ...patch, assignee_email: ohneMich.assignee_email, assignee_emails: ohneMich.assignee_emails }
      : { ...ticket, ...patch };
  }

  if (wert === 'entfaellt') {
    const mit = await zustaendigeAendern(ticket.id, { dazu: email });
    patch.assignee_email = mit.assignee_email;
    patch.assignee_emails = mit.assignee_emails;
    await base44.entities.Ticket.update(ticket.id, { uebernahme_antwort: patch.uebernahme_antwort, uebernahme_am: patch.uebernahme_am, uebernahme_von: patch.uebernahme_von });
    if (darfArchivieren) {
      const res = await ticketBereinigen('archivieren', [ticket.id], 'nicht_mehr_relevant');
      if (res.abgelehnt.length) throw new Error(res.abgelehnt[0].grund || 'Archivieren abgelehnt');
      return { ...ticket, ...patch, archiviert: true };
    }
    return { ...ticket, ...patch };
  }
  throw new Error('Unbekannte Antwort');
}

// Zusatzangaben zu einer Antwort (Reststunden, Fälligkeit, worauf gewartet wird …)
export async function speichereDetail(ticket, patch) {
  await base44.entities.Ticket.update(ticket.id, patch);
  return { ...ticket, ...patch };
}

// Mehrere Tickets nacheinander beantworten — wenige gleichzeitig, damit nichts gedrosselt wird.
export async function antworteAlle(tickets, wert, kontext, onFortschritt) {
  const ergebnis = [];
  const fehler = [];
  let i = 0;
  const arbeiter = async () => {
    while (i < tickets.length) {
      const t = tickets[i++];
      try { ergebnis.push(await antworte(t, wert, kontext)); } catch (e) { fehler.push({ ticket: t, text: e?.message || 'Fehler' }); }
      onFortschritt?.(ergebnis.length + fehler.length, tickets.length);
    }
  };
  await Promise.all([arbeiter(), arbeiter(), arbeiter()]);
  return { ergebnis, fehler };
}

export const meldeHinweis = (email, art, text, projectId) =>
  base44.entities.UebernahmeHinweis.create({
    person_email: email, art, text: text.trim(), ...(projectId ? { project_id: projectId } : {}),
  });

// Gesamtbild für Projektverantwortliche und Führung.
export async function ladeUebernahmeTeam() {
  const [tickets, projekte, clients, members, hinweise] = await Promise.all([
    base44.entities.Ticket.filter(ohneArchiv({}), 'order', 5000),
    base44.entities.Project.filter(PROJEKT_LAUFEND, 'title', 500),
    base44.entities.Client.list('name', 1000),
    base44.entities.TeamMember.filter({ active: { $ne: false } }, 'name', 200),
    base44.entities.UebernahmeHinweis.filter({ erledigt: { $ne: true } }, '-created_date', 500).catch(() => []),
  ]);
  const projektById = Object.fromEntries(projekte.map((p) => [p.id, p]));
  const imBild = tickets.filter((t) => imUmfang(t) && projektById[t.project_id]);
  return { tickets: imBild, projekte, projektById, clients, members, hinweise };
}

// Fortschritt je Person: was noch ohne Antwort bei ihr liegt und was sie schon beantwortet hat.
export function fortschrittJePerson(tickets, members) {
  const zeilen = {};
  const zeile = (email) => {
    const k = (email || '').toLowerCase();
    if (!zeilen[k]) zeilen[k] = { email: k, offen: 0, bestaetigt: 0, zurueck: 0 };
    return zeilen[k];
  };
  members.forEach((m) => zeile(m.email));
  tickets.forEach((t) => {
    if (brauchtAntwort(t)) zustaendigeVon(t).forEach((e) => { zeile(e).offen += 1; });
    if (istBestaetigt(t) && t.uebernahme_von) {
      const z = zeile(t.uebernahme_von);
      z.bestaetigt += 1;
      if (t.uebernahme_antwort === 'zurueck') z.zurueck += 1;
    }
  });
  const name = Object.fromEntries(members.map((m) => [(m.email || '').toLowerCase(), m.name]));
  return Object.values(zeilen)
    .map((z) => ({ ...z, name: name[z.email] || z.email, gesamt: z.offen + z.bestaetigt }))
    .filter((z) => z.gesamt > 0)
    .sort((a, b) => b.offen - a.offen);
}

// Topf: zurückgegebene Tickets, die noch niemand neu übernommen hat.
export const imTopf = (t) => t.uebernahme_antwort === 'zurueck';
export const istArchivVorschlag = (t) => t.uebernahme_antwort === 'entfaellt' && !t.archiviert;

// Neu verteilen: die neue Person bestätigt das Ticket selbst in ihrer Übernahme.
// von = wer weitergibt: nur diese Person wird ersetzt, weitere Zuständige bleiben.
// Ohne von (Verteilen aus dem Topf durch die Projektleitung) wird die Zuständigkeit gesetzt.
export async function verteileNeu(ticket, email, { von } = {}) {
  const patch = { uebernahme_antwort: null, uebernahme_am: null, uebernahme_von: null };
  const neu = await zustaendigeAendern(ticket.id, von
    ? { ersetzen: { alt: von, neu: email } }
    : { setzen: email ? [email] : [] });
  await base44.entities.Ticket.update(ticket.id, patch);
  return { ...ticket, ...patch, assignee_email: neu.assignee_email, assignee_emails: neu.assignee_emails };
}

// Archiv-Vorschlag ablehnen: das Ticket bleibt und geht zurück an die zuständige Person.
export async function vorschlagAblehnen(ticket) {
  const patch = { uebernahme_antwort: null, uebernahme_am: null, uebernahme_von: null };
  await base44.entities.Ticket.update(ticket.id, patch);
  return { ...ticket, ...patch };
}
