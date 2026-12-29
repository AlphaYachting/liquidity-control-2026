import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { istInhaber } from '@/lib/auslastung/inhaber';
import Liste from '@/components/arbeitszeit/Mitarbeiterdaten';

// Eigener Menüpunkt (Wunsch Alfons 29.12.2026). ?person=<E-Mail> öffnet gleich die Person (Link aus den Freigaben).
export default function Mitarbeiterdaten() {
  const { user } = useAuth();
  const [suche] = useSearchParams();
  if (!istInhaber(user)) return null;
  return (
    <div className="max-w-[1200px] mx-auto space-y-5">
      <h1 className="text-page uppercase text-foreground">Mitarbeiterdaten</h1>
      <Liste person={suche.get('person')} />
    </div>
  );
}
