import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import useProjektAufgaben from '@/hooks/useProjektAufgaben';
import { useProjektKontext } from '@/lib/sprint/useProjektKontext';
import { ohneArchiv } from '@/lib/sprint/aktivFilter';
import { gebuchtGesamtStunden, budgetStunden, ticketKennzahlen } from '@/lib/projekt/appProjektStand';

// Kennzahlen des Projekt-Cockpits. Mit verknüpftem App-Projekt: Tickets und Zeitbuchungen
// der App plus aWork-Stand bis zur Umstellung — dieselben Summen wie im Projektkopf
// (Backend projektZeitSummen). Ohne App-Projekt bleibt es beim aWork-Abzug.
export default function useCockpitKennzahlen({ appProjektId, aworkProjectId }) {
  // aWork nur abfragen, wenn kein App-Projekt verknüpft ist
  const awork = useProjektAufgaben({ projectId: appProjektId, aworkProjectId: appProjektId ? null : aworkProjectId });
  const { data: kontext } = useProjektKontext(appProjektId);

  const { data: tickets, isLoading: ticketsLaden } = useQuery({
    queryKey: ['cockpitTickets', appProjektId || null],
    enabled: !!appProjektId,
    staleTime: 60 * 1000,
    queryFn: () => base44.entities.Ticket.filter(
      ohneArchiv({ project_id: appProjektId }), 'order', 2000, 0, ['id', 'status', 'planned_for', 'fenster_tage'],
    ),
  });

  const { data: sprints = [] } = useQuery({
    queryKey: ['cockpitSprints', appProjektId || null],
    enabled: !!appProjektId,
    staleTime: 5 * 60 * 1000,
    queryFn: () => base44.entities.Sprint.filter(
      { project_id: appProjektId }, 'start_date', 100, 0, ['id', 'status', 'target_hours', 'delivery_date'],
    ),
  });

  return useMemo(() => {
    if (!appProjektId) return { ...awork, quelle: awork.quelle === 'awork' ? 'awork' : 'keine' };
    const project = kontext?.project;
    const appH = Number(kontext?.summen?.gebucht_gesamt) || 0;
    const ausAworkH = Number(project?.awork_altstand_stunden) || 0;
    const gebuchtH = gebuchtGesamtStunden(project, appH);
    const budgetH = budgetStunden(project, sprints);
    const k = ticketKennzahlen(tickets || []);
    return {
      quelle: 'app',
      isLoading: !kontext || ticketsLaden,
      isError: false,
      aufgaben: awork.aufgaben,
      kennzahlen: {
        gesamt: k.gesamt,
        erledigt: k.erledigt,
        offen: k.offen,
        blockiert: k.wartet,
        erledigt_prozent: k.erledigtProzent,
        budget_verbraucht_prozent: budgetH > 0 ? Math.round((gebuchtH / budgetH) * 100) : null,
        geplante_minuten: Math.round(budgetH * 60),
        gebuchte_minuten: Math.round(gebuchtH * 60),
        gebucht_aus_awork_stunden: ausAworkH,
        gebucht_in_app_stunden: appH,
        budget_quelle: 'projekt',
        naechste_frist: k.naechsteFrist,
        ueberfaellig_anzahl: k.ueberfaellig,
        letzte_aktivitaet: null,
        zuletzt_synchronisiert: null,
        daten_veraltet: false,
      },
    };
  }, [appProjektId, awork, kontext, tickets, ticketsLaden, sprints]);
}
