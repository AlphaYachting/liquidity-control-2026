import React, { useState } from 'react';
import SupportOhneZeitDialog from '@/components/sprint/SupportOhneZeitDialog';
import WartetDialog from '@/components/sprint/WartetDialog';
import { ticketStatusSetzen } from '@/lib/sprint/routine';
import { supportOhneZeit } from '@/lib/sprint/supportErledigt';

// Statuswechsel für Tickets — Routinen gehen beim Erledigen sofort in die nächste Runde,
// Termin automatisch nach Rhythmus (29.10.2026, vorher Datumsabfrage);
// Support-Tickets ohne gebuchte Zeit fragen nach Zeit oder Grund (21.10.2026);
// „Wartet“ fragt, auf wen (28.12.2026) — damit „Mein Tag“ ans Nachfassen erinnern kann.
export default function useTicketStatus(onDone) {
  const [ohneZeit, setOhneZeit] = useState(null);
  const [wartetTicket, setWartetTicket] = useState(null);

  const weiter = async (ticket, status, optionen) => {
    await ticketStatusSetzen(ticket, status, optionen);
    onDone();
  };

  const setStatus = async (ticket, status) => {
    if (status === 'wartet' && ticket.status !== 'wartet') {
      setWartetTicket(ticket);
      return;
    }
    if (status === 'erledigt' && ticket.status !== 'erledigt') {
      const pruef = await supportOhneZeit(ticket);
      if (pruef) {
        setOhneZeit({ ticket, project: pruef.project });
        return;
      }
    }
    await weiter(ticket, status);
  };

  const dialog = (
    <>
      <SupportOhneZeitDialog
        offen={ohneZeit}
        onCancel={() => setOhneZeit(null)}
        onConfirm={async () => {
          const t = ohneZeit.ticket;
          setOhneZeit(null);
          await weiter(t, 'erledigt');
        }}
      />
      <WartetDialog
        ticket={wartetTicket}
        onCancel={() => setWartetTicket(null)}
        onConfirm={async (wartet) => {
          await weiter(wartetTicket, 'wartet', { wartet });
          setWartetTicket(null);
        }}
      />
    </>
  );

  return { setStatus, dialog };
}
