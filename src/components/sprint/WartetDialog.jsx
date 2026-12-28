import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export const WARTET_OPTIONEN = [
  { value: 'kunde', label: 'Kunde' },
  { value: 'intern', label: 'Intern' },
  { value: 'lieferant', label: 'Lieferant' },
];

// Auswahl „auf wen?“ — auch im Aufgabenfenster verwendet
export function WartetFelder({ auf, worauf, onAuf, onWorauf }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {WARTET_OPTIONEN.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={auf === o.value}
            onClick={() => onAuf(o.value)}
            className={`h-10 px-4 rounded border text-sm font-semibold ${auf === o.value ? 'border-foreground bg-foreground text-background' : 'border-[#d4d4d4] bg-white text-foreground hover:bg-muted'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <Input
        aria-label="Worauf wird gewartet?"
        placeholder="Worauf? z. B. Freigabe Startseite (optional)"
        value={worauf || ''}
        onChange={(e) => onWorauf(e.target.value)}
      />
    </div>
  );
}

// Beim Umstellen auf „wartet“: auf wen? Das Datum setzt die App selbst, nach fünf Arbeitstagen erinnert sie.
export default function WartetDialog({ ticket, onCancel, onConfirm }) {
  const [auf, setAuf] = useState('');
  const [worauf, setWorauf] = useState('');
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  useEffect(() => { setAuf(''); setWorauf(''); setBusy(false); setFehler(''); }, [ticket]);

  const speichern = async () => {
    setBusy(true);
    setFehler('');
    try {
      await onConfirm({ auf, worauf: worauf.trim() });
    } catch (e) {
      setFehler(e?.message || 'Speichern fehlgeschlagen');
    }
    setBusy(false);
  };

  return (
    <Dialog open={!!ticket} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Auf wen wartet diese Aufgabe?</DialogTitle>
          <DialogDescription>{ticket?.title} — nach fünf Arbeitstagen erinnert dich „Mein Tag“ ans Nachfassen.</DialogDescription>
        </DialogHeader>
        <WartetFelder auf={auf} worauf={worauf} onAuf={setAuf} onWorauf={setWorauf} />
        {fehler && <p className="text-sm text-status-critical">{fehler}</p>}
        <div className="flex gap-2">
          <Button disabled={!auf || busy} onClick={speichern}>{busy ? 'Speichert…' : 'Speichern'}</Button>
          <Button variant="ghost" onClick={onCancel}>Abbrechen</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
