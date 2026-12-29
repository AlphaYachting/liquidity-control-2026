import React from 'react';
import { RITTLER } from '@/components/sprint/sprintConfig';
import GlobalSearch from '@/components/search/GlobalSearch';
import RueckmeldungKnopf from '@/components/rueckmeldung/RueckmeldungKnopf';
import NeuigkeitenKnopf from '@/components/neuigkeiten/NeuigkeitenKnopf';
import AnwesenheitsKnopf from '@/components/arbeitszeit/AnwesenheitsKnopf';
import { useAuth } from '@/lib/AuthContext';
import { useArbeitszeitAktiv } from '@/lib/arbeitszeit/useAnwesenheit';

// Auf dem Handy rutscht das Feld in eine eigene Zeile unter die Kopfleiste.
// Der Arbeitszeit-Block (Kommen/Pause/Gehen) erscheint nur, wo die neue Erfassung gilt; dann wird die
// Zeile breiter und die Rückmeldung zeigt nur ihr Symbol. Für alle anderen bleibt die Leiste unverändert.
export default function Kopfleiste() {
  const { user } = useAuth();
  const neu = useArbeitszeitAktiv(user?.email);
  return (
    <header
      className="sticky top-0 z-30 bg-background border-b"
      style={{ borderColor: RITTLER.line }}
    >
      <div className="max-w-[1600px] mx-auto px-4 md:px-6 lg:px-8 py-2 flex justify-center pl-14 md:pl-6">
        {/* Rückmeldung immer sichtbar direkt rechts neben der Suche */}
        <div className={`w-full ${neu ? 'max-w-[1160px] flex-wrap xl:flex-nowrap' : 'max-w-[860px]'} flex items-center justify-center gap-2`}>
          <div className="flex-1 min-w-0 flex justify-center">
            <GlobalSearch />
          </div>
          <RueckmeldungKnopf kompakt={neu} />
          <NeuigkeitenKnopf />
          {/* Handy und schmale Fenster: der Arbeitszeit-Block bekommt eine eigene Zeile */}
          {neu && <div className="basis-full xl:basis-auto flex justify-end shrink-0 empty:hidden"><AnwesenheitsKnopf /></div>}
        </div>
      </div>
    </header>
  );
}