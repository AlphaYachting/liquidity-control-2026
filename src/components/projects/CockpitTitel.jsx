import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Titel des Projekt-Cockpits — nur Admins dürfen umbenennen (Entscheidung 16.12.2026).
// Geändert wird ausschließlich LiquidityProject.project_name; der Projekttitel bleibt.
export default function CockpitTitel({ project, onSave }) {
  const [bearbeiten, setBearbeiten] = useState(false);
  const [wert, setWert] = useState('');
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => base44.auth.me() });
  const istAdmin = me?.role === 'admin';

  // Titel des verknüpften Projekts — erst beim Öffnen laden (beide Richtungen der Verknüpfung)
  const { data: projektTitel } = useQuery({
    queryKey: ['cockpitProjektTitel', project.id, project.project_ref_id],
    enabled: bearbeiten,
    queryFn: async () => {
      const ref = project.project_ref_id
        ? await base44.entities.Project.get(project.project_ref_id).catch(() => null)
        : (await base44.entities.Project.filter({ liquidity_project_id: project.id }, '-created_date', 1))[0];
      return (ref?.title || '').replace(/\s+/g, ' ').replace(/[\s+\-–]+$/, '').trim();
    },
  });

  const neu = wert.trim();
  const speichern = () => {
    if (!neu) return;
    if (neu !== project.project_name) onSave(neu);
    setBearbeiten(false);
  };

  if (!bearbeiten) {
    return (
      <div className="flex items-start gap-1.5 min-w-0">
        <h1 className="text-lg sm:text-xl font-bold leading-snug">{project.project_name}</h1>
        {istAdmin && (
          <button type="button" title="Titel ändern"
            onClick={() => { setWert(project.project_name || ''); setBearbeiten(true); }}
            className="mt-1.5 text-muted-foreground opacity-60 hover:opacity-100 hover:text-foreground flex-shrink-0">
            <Pencil className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5 w-full max-w-xl">
      <div className="flex items-center gap-2">
        <Input autoFocus value={wert} onChange={(e) => setWert(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') speichern(); if (e.key === 'Escape') setBearbeiten(false); }}
          className="h-9 text-base font-bold" />
        <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!neu} onClick={speichern}>Speichern</Button>
        <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" onClick={() => setBearbeiten(false)}>Abbrechen</Button>
      </div>
      {projektTitel && projektTitel !== neu && (
        <button type="button" onClick={() => setWert(projektTitel)}
          className="text-xs text-muted-foreground hover:text-foreground hover:underline text-left">
          Projekttitel übernehmen: „{projektTitel}“
        </button>
      )}
    </div>
  );
}
