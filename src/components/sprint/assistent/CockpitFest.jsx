import React from 'react';
import { Label } from '@/components/ui/label';

// Start aus einem Projekt-Cockpit: das Cockpit steht fest, es wird kein neues angelegt.
// Laufende Projekte desselben Kunden nur als Information — eine Folgephase wird
// ein eigenes Projekt mit eigenem Cockpit (Entscheidung 16.12.2026).
export default function CockpitFest({ name, laufendeProjekte = [] }) {
  return (
    <div className="space-y-2">
      <div>
        <Label>Projekt-Cockpit</Label>
        <p className="mt-1 rounded border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">
          Wird mit dem Projekt-Cockpit „{name}“ verknüpft.
        </p>
      </div>
      {laufendeProjekte.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Für diesen Kunden läuft bereits: {laufendeProjekte.map((p) => `„${p.title}“`).join(', ')}.
          Das neue Projekt wird eigenständig mit eigenem Cockpit angelegt.
        </p>
      )}
    </div>
  );
}
