import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { ohneArchiv } from '@/lib/sprint/aktivFilter';
import { projectTypeOf } from '@/components/sprint/projectTypes';
import { stundenVon } from '@/lib/sprint/behaelterZahlen';
import { appProjektStand, gebuchtGesamtStunden, budgetStunden } from '@/lib/projekt/appProjektStand';

const SEITE = 2000;

// Zeitbuchungen aller verknüpften Projekte — nur die nötigen Felder, seitenweise
async function ladeZeiten(ids) {
  const alle = [];
  for (let skip = 0; ; skip += SEITE) {
    const seite = await base44.entities.TimeEntry.filter(
      { project_id: { $in: ids } }, '-entry_date', SEITE, skip,
      ['project_id', 'duration_minutes', 'hours', 'abrechnungsstatus', 'verrechenbar'],
    );
    alle.push(...seite);
    if (seite.length < SEITE) return alle;
  }
}

// Projektstand je Cockpit aus den App-Daten des verknüpften Projekts — gebündelt für die
// Cockpit-Liste: vier Abfragen für alle Cockpits statt einer je Zeile (Entscheidung 16.12.2026).
// Ergebnis: { [Project.id]: { typ, stand, gebuchtH, offenH } }
export default function useCockpitAppStand(cockpits = []) {
  const ids = useMemo(
    () => [...new Set(cockpits.map((c) => c.project_ref_id).filter(Boolean))].sort(),
    [cockpits],
  );

  return useQuery({
    queryKey: ['cockpitAppStand', ids],
    enabled: ids.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const [projekte, tickets, sprints, zeiten] = await Promise.all([
        base44.entities.Project.filter({ id: { $in: ids } }, 'id', ids.length + 10, 0,
          ['id', 'is_legacy', 'abrechnungsmodell', 'aufwand_art', 'target_hours', 'awork_altstand_stunden']),
        base44.entities.Ticket.filter(ohneArchiv({ project_id: { $in: ids } }), 'order', 10000, 0,
          ['project_id', 'status', 'planned_for', 'fenster_tage']),
        base44.entities.Sprint.filter({ project_id: { $in: ids } }, 'start_date', 2000, 0,
          ['project_id', 'status', 'target_hours', 'delivery_date']),
        ladeZeiten(ids),
      ]);

      const gruppe = (liste) => liste.reduce((m, x) => { (m[x.project_id] ||= []).push(x); return m; }, {});
      const ticketsJe = gruppe(tickets);
      const sprintsJe = gruppe(sprints);
      const zeitenJe = gruppe(zeiten);

      const ergebnis = {};
      projekte.forEach((p) => {
        const eigeneZeiten = zeitenJe[p.id] || [];
        const appH = eigeneZeiten.reduce((s, e) => s + stundenVon(e), 0);
        // Noch nicht verrechnet: offen und nicht als „nicht verrechenbar“ markiert
        const offenH = eigeneZeiten
          .filter((e) => (e.abrechnungsstatus || 'offen') === 'offen' && e.verrechenbar !== false)
          .reduce((s, e) => s + stundenVon(e), 0);
        const gebuchtH = gebuchtGesamtStunden(p, appH);
        const eigeneSprints = sprintsJe[p.id] || [];
        ergebnis[p.id] = {
          typ: projectTypeOf(p),
          gebuchtH,
          offenH,
          stand: appProjektStand({
            tickets: ticketsJe[p.id] || [],
            sprints: eigeneSprints,
            gebuchtH,
            budgetH: budgetStunden(p, eigeneSprints),
          }),
        };
      });
      return ergebnis;
    },
  });
}
