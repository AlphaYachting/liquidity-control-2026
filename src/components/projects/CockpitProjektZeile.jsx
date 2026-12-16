import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FolderPlus, Loader2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import ZumProjektLink from '@/components/projekt/ZumProjektLink';
import { wizardAusCockpit } from '@/lib/projekt/wizardAusCockpit';

// Zeile „Zum Projekt“ im Cockpit. Ohne verknüpftes Projekt (in keiner Richtung) können
// Admins das Projekt über den bestehenden Anlage-Assistenten anlegen (Entscheidung 16.12.2026).
export default function CockpitProjektZeile({ cockpit }) {
  const navigate = useNavigate();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const refId = cockpit.project_ref_id || null;
  const archiviert = cockpit.billing_relevance_status === 'archived' || cockpit.excluded_from_project_cockpit;

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => base44.auth.me() });
  // Einseitige Verknüpfung: Projekt zeigt aufs Cockpit, project_ref_id fehlt
  const { data: rueckProjekt, isLoading } = useQuery({
    queryKey: ['cockpitRueckProjekt', cockpit.id],
    enabled: !refId,
    staleTime: 60 * 1000,
    queryFn: async () => (await base44.entities.Project.filter({ liquidity_project_id: cockpit.id }, '-created_date', 1))[0] || null,
  });

  const projektId = refId || rueckProjekt?.id || null;
  if (projektId) {
    return <div className="border-t border-border/60 pt-3"><ZumProjektLink projectRefId={projektId} /></div>;
  }
  if (isLoading || archiviert || me?.role !== 'admin') return null;

  const anlegen = async () => {
    setLaeuft(true);
    setFehler('');
    try {
      navigate('/sprint/neu', { state: await wizardAusCockpit(cockpit) });
    } catch (e) {
      setFehler(e?.message || 'Assistent konnte nicht geöffnet werden.');
      setLaeuft(false);
    }
  };

  return (
    <div className="border-t border-border/60 pt-3 flex items-center gap-3 flex-wrap">
      <span className="text-xs text-status-attention">Kein Projekt verknüpft.</span>
      <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5" disabled={laeuft} onClick={anlegen}>
        {laeuft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderPlus className="w-3.5 h-3.5" />}
        Projekt anlegen
      </Button>
      {fehler && <span className="text-xs text-status-critical">{fehler}</span>}
    </div>
  );
}
