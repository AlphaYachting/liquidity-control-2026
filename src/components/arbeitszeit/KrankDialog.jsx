import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { STATUS_COLORS } from '@/components/sprint/sprintConfig';
import { allesNeuLaden, rufe, vorgangsnummer } from '@/lib/arbeitszeit/abwesenheiten';

// Krank melden: gilt sofort, ohne Genehmigung. Wer gerade da ist, wird dabei ausgestempelt.
export default function KrankDialog({ email, da = false, timer = null, onClose }) {
  const vorgang = useMemo(vorgangsnummer, []);
  const [bis, setBis] = useState('');
  const [vertretung, setVertretung] = useState('');
  const [notiz, setNotiz] = useState('');
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState('');
  const { data: team = [] } = useQuery({
    queryKey: ['abwesenheitTeam'],
    staleTime: 5 * 60 * 1000,
    queryFn: () => base44.entities.TeamMember.filter({ active: { $ne: false } }, 'name', 200),
  });

  const melden = async () => {
    setSendet(true); setFehler('');
    const r = await rufe('abwesenheit', { aktion: 'krank', vorgang_id: vorgang, notiz, ...(bis ? { bis } : {}), ...(vertretung ? { vertretung_email: vertretung } : {}) });
    setSendet(false);
    if (r.fehler) { setFehler(r.fehler); return; }
    allesNeuLaden();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{da ? 'Krank nach Hause' : 'Heute krank melden'}</DialogTitle>
          <DialogDescription>
            Gilt sofort. {da ? 'Du wirst jetzt ausgestempelt, der Rest des Tages fehlt dir nicht. ' : ''}Alfons sieht die Meldung, die Kollegen sehen nur „abwesend“. Dein nächstes „Kommen“ beendet sie von selbst.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {timer && (
            <div>
              <Label htmlFor="krank-notiz">Der Timer auf {timer.projekt_titel || 'Projekt'} wird gebucht. Was wurde gemacht?</Label>
              <Input id="krank-notiz" className="mt-1" value={notiz} onChange={(e) => setNotiz(e.target.value)} />
            </div>
          )}
          <div>
            <Label htmlFor="krank-bis">Voraussichtlich bis (wenn du es schon weißt)</Label>
            <Input id="krank-bis" type="date" className="mt-1" value={bis} onChange={(e) => setBis(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="krank-vt">Vertretung für fällige Aufgaben</Label>
            <select id="krank-vt" className="mt-1 h-10 w-full rounded border border-input bg-background px-3 text-sm" value={vertretung} onChange={(e) => setVertretung(e.target.value)}>
              <option value="">noch offen</option>
              {team.filter((m) => String(m.email).toLowerCase() !== String(email).toLowerCase()).map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
            </select>
          </div>
          {fehler && <p className="text-sm" style={{ color: STATUS_COLORS.critical }}>{fehler}</p>}
          <Button className="w-full" disabled={sendet} onClick={melden}>{sendet ? 'Sendet…' : 'Krank melden'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
