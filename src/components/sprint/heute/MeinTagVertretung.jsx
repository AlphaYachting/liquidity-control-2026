import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { KARTE, Titel } from '@/components/sprint/heute/MeinTagBausteine';
import MeinTagZeile from '@/components/sprint/heute/MeinTagZeile';
import { RITTLER } from '@/components/sprint/sprintConfig';
import useTicketStatus from '@/hooks/useTicketStatus';
import { useVertretungen } from '@/lib/zeit/abwesenheit';
import { istAktiv, ohneArchiv } from '@/lib/sprint/aktivFilter';
import { istZustaendig, normMail, zugewiesenAnFilter } from '@/lib/sprint/zustaendige';
import { wochenEnde } from '@/lib/sprint/meinTag';

const eindeutig = (liste) => [...new Set(liste.filter(Boolean))];

// „In Vertretung“: was bei abwesenden Personen überfällig ist oder diese Woche fällig wird.
// Eigene Abfrage und eigener Ladezustand — „Mein Tag“ wartet nicht darauf. Ohne Vertretung lädt nichts.
export default function MeinTagVertretung({ email, heute, members = [], onOeffnen, aktivId }) {
  const vertretungen = useVertretungen(email);
  const personen = vertretungen.map((v) => normMail(v.person_email));
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ['vertretungAufgaben', personen.join(','), heute],
    enabled: personen.length > 0,
    queryFn: async () => {
      const bis = wochenEnde(heute);
      const rows = await base44.entities.Ticket.filter(
        ohneArchiv({
          $or: personen.flatMap((p) => zugewiesenAnFilter(p).$or),
          status: { $in: ['offen', 'in_arbeit'] },
          planned_for: { $lte: bis },
        }), 'planned_for', 300,
      );
      // Was ich ohnehin selbst habe, steht schon in meinen eigenen Listen
      const tickets = rows.filter((t) => t.planned_for && t.planned_for <= bis && !istZustaendig(t, email));
      const projektIds = eindeutig(tickets.map((t) => t.project_id));
      const projects = projektIds.length ? await base44.entities.Project.filter({ id: { $in: projektIds } }, 'title', 300) : [];
      const clientIds = eindeutig(projects.map((p) => p.client_id));
      const clients = clientIds.length ? await base44.entities.Client.filter({ id: { $in: clientIds } }, 'name', 300) : [];
      return { tickets, projects, clients };
    },
  });

  const { setStatus, dialog } = useTicketStatus(() => {
    qc.invalidateQueries({ queryKey: ['vertretungAufgaben'] });
    qc.invalidateQueries({ queryKey: ['sprintHeute'] });
  });

  if (!personen.length || !data) return dialog;
  const projectById = Object.fromEntries(data.projects.map((p) => [p.id, p]));
  const clientById = Object.fromEntries(data.clients.map((c) => [c.id, c]));
  const nameVon = (m) => members.find((x) => normMail(x.email) === m)?.name || m;

  return (
    <>
      {personen.map((p) => {
        const liste = data.tickets.filter((t) => istZustaendig(t, p) && istAktiv(projectById[t.project_id]));
        return (
          <div key={p} className={KARTE}>
            <Titel className="mb-1">In Vertretung für {nameVon(p)} ({liste.length})</Titel>
            <p className="text-[12.5px] mb-1" style={{ color: RITTLER.textSecondary }}>
              {liste.length
                ? 'Überfällig oder diese Woche fällig. Die Zuständigkeit bleibt, deine Zeit buchst du ganz normal darauf.'
                : 'Derzeit ist nichts fällig.'}
            </p>
            {liste.map((t) => {
              const project = projectById[t.project_id];
              return (
                <MeinTagZeile
                  key={t.id}
                  ticket={t}
                  project={project}
                  client={clientById[project?.client_id]}
                  projektName={project?.title || 'Projekt'}
                  heute={heute}
                  onStatusChange={setStatus}
                  onOeffnen={onOeffnen}
                  aktiv={t.id === aktivId}
                />
              );
            })}
          </div>
        );
      })}
      {dialog}
    </>
  );
}
