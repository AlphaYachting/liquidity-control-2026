import { base44 } from '@/api/base44Client';
import { abTermine, sprintGroesseAus } from '@/lib/crm/abTermine';

// Abrechnungsmodell des Cockpits → Projekttyp. Pauschal/unbekannt bleibt leer:
// Sprint oder Pauschalprojekt ist eine bewusste Wahl im Assistenten.
const TYP_AUS_MODELL = { retainer: 'container', aufwand: 'regie' };

const gleich = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

// Startkeim für den Anlage-Wizard aus einem Projekt-Cockpit ohne Projekt (Entscheidung 16.12.2026):
// kein neuer Anlageweg — der bestehende Assistent wird vorausgefüllt und fest mit
// diesem Cockpit verknüpft. Keine neue Anzahlungs-Anweisung, das Cockpit besteht bereits.
export async function wizardAusCockpit(cockpit) {
  const [auftraege, members] = await Promise.all([
    base44.entities.ConfirmedOrder.filter({ project_id: cockpit.id }, '-created_date', 50),
    base44.entities.TeamMember.filter({ active: true }, 'name', 100),
  ]);
  const order = auftraege.find((o) => o.status !== 'cancelled') || null;

  let client = null;
  if (order?.sevdesk_contact_id) {
    client = (await base44.entities.Client.filter({ sevdesk_contact_id: order.sevdesk_contact_id }, '-created_date', 1))[0] || null;
  }
  if (!client && cockpit.customer) {
    client = (await base44.entities.Client.filter({ name: cockpit.customer }, '-created_date', 1))[0] || null;
  }

  const pmName = cockpit.project_manager || order?.responsible_project_manager || '';
  const pm = pmName
    ? members.find((m) => gleich(m.name, pmName) || gleich(m.email, pmName))
      || members.find((m) => gleich((m.name || '').split(' ')[0], pmName))
    : null;

  const betrag = Number(order?.total_net_amount) || Number(cockpit.total_net_amount) || 0;
  const termine = abTermine(order);

  return {
    seed: {
      client_id: client?.id || '',
      type: TYP_AUS_MODELL[cockpit.abrechnungsmodell] || '',
      pm_email: pm?.email || '',
      title: cockpit.project_name || '',
      cockpit_id: cockpit.id,
      cockpit_name: cockpit.project_name || '',
      aus_cockpit: true,
      budget_betrag: betrag ? String(betrag) : '',
    },
    sprint: { start_date: termine.start, delivery_date: termine.lieferung, size: sprintGroesseAus(termine) },
    handoff: order
      ? {
          confirmed_order_id: order.id,
          ab_start: termine.start,
          ab_liefertermin: termine.lieferung,
          customer: cockpit.customer || order.customer || '',
          project_name: cockpit.project_name || order.project_name || '',
          total_net: Number(order.total_net_amount) || 0,
          advance_percent: 0,
          ab_required: false,
          pm: pm?.email || '',
          context_text: '',
        }
      : null,
  };
}
