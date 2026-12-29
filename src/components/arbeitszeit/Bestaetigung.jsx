import React, { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { RITTLER, STATUS_COLORS } from '@/components/sprint/sprintConfig';
import { bestaetigungHochladen, bestaetigungOeffnen } from '@/lib/arbeitszeit/abwesenheiten';

// Bestätigung (Arzt, Krankenstand) anhängen oder öffnen. Privat: sichtbar nur für die Person und den Inhaber.
export default function Bestaetigung({ ziel, eintrag, onGeaendert, nurAnsehen = false, text = 'Bestätigung anhängen' }) {
  const feld = useRef(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const waehlen = async (e) => {
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (!datei) return;
    setLaeuft(true); setFehler('');
    const r = await bestaetigungHochladen({ ziel, id: eintrag.id, datei });
    setLaeuft(false);
    if (r.fehler) setFehler(r.fehler); else onGeaendert?.();
  };
  const klasse = 'inline-flex items-center gap-1 text-xs underline shrink-0';
  return (
    <span className="inline-flex items-center gap-2">
      {eintrag.nachweis_uri && (
        <button type="button" className={klasse} style={{ color: RITTLER.black }} onClick={() => bestaetigungOeffnen(eintrag.nachweis_uri)} title={eintrag.nachweis_name}>
          <Paperclip className="w-3 h-3" /> Bestätigung öffnen
        </button>
      )}
      {!nurAnsehen && !eintrag.nachweis_uri && (
        <>
          <input ref={feld} type="file" accept="image/*,.pdf" className="hidden" onChange={waehlen} />
          <button type="button" disabled={laeuft} className={klasse} style={{ color: RITTLER.black }} onClick={() => feld.current?.click()}>
            <Paperclip className="w-3 h-3" /> {laeuft ? 'Lädt hoch…' : text}
          </button>
        </>
      )}
      {fehler && <span className="text-xs" style={{ color: STATUS_COLORS.critical }}>{fehler}</span>}
    </span>
  );
}
