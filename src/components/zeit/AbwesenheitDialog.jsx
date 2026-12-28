import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { todayIso, fmtDate } from '@/components/sprint/sprintConfig';
import { useZugriff } from '@/lib/useZugriff';
import { normMail } from '@/lib/sprint/zustaendige';
import { abwesenheitBeenden, abwesenheitSpeichern, BIS_AUF_WEITERES, useAbwesenheiten } from '@/lib/zeit/abwesenheit';

const feld = 'mt-1 h-10 w-full rounded border border-input bg-background px-3 text-sm';

// Abwesenheit eintragen: jede Person für sich, die Führung für alle.
export default function AbwesenheitDialog({ open, onOpenChange, email }) {
  const zugriff = useZugriff();
  const istFuehrung = zugriff.darf('fuehrung');
  const [person, setPerson] = useState(email);
  const [von, setVon] = useState(todayIso());
  const [bis, setBis] = useState('');
  const [offenesEnde, setOffenesEnde] = useState(false);
  const [vertretung, setVertretung] = useState('');
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');

  const { data: team = [] } = useQuery({
    queryKey: ['abwesenheitTeam'],
    enabled: open,
    staleTime: 5 * 60 * 1000,
    queryFn: () => base44.entities.TeamMember.filter({ active: { $ne: false } }, 'name', 200),
  });
  const { data: eintraege = [] } = useAbwesenheiten({ email: istFuehrung ? null : email, enabled: open });
  const nameVon = (m) => team.find((t) => normMail(t.email) === normMail(m))?.name || m;

  useEffect(() => {
    if (!open) return;
    setPerson(email); setVon(todayIso()); setBis(''); setOffenesEnde(false); setVertretung(''); setFehler('');
  }, [open, email]);

  const ausfuehren = async (fn) => {
    setBusy(true);
    setFehler('');
    try { await fn(); return true; } catch (e) { setFehler(e?.message || 'Speichern fehlgeschlagen'); return false; } finally { setBusy(false); }
  };
  const speichern = async () => {
    const ok = await ausfuehren(() => abwesenheitSpeichern({ person, von, bis: offenesEnde ? null : bis, vertretung }));
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Abwesenheit</DialogTitle>
          <DialogDescription>
            Die Vertretung sieht fällige Aufgaben, Routinen und Post in ihrem „Mein Tag“. Die Zuständigkeit bleibt unverändert. Der Grund wird nicht erfasst.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {istFuehrung && (
            <div>
              <Label htmlFor="abw-person">Wer ist nicht da?</Label>
              <select id="abw-person" className={feld} value={person} onChange={(e) => setPerson(e.target.value)}>
                {team.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="abw-von">Von</Label>
              <Input id="abw-von" type="date" className="mt-1" value={von} onChange={(e) => setVon(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="abw-bis">Bis einschließlich</Label>
              <Input id="abw-bis" type="date" className="mt-1" min={von} value={offenesEnde ? '' : bis} disabled={offenesEnde} onChange={(e) => setBis(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={offenesEnde} onChange={(e) => setOffenesEnde(e.target.checked)} />
            Bis auf Weiteres (Ende noch offen)
          </label>
          <div>
            <Label htmlFor="abw-vertretung">Vertretung</Label>
            <select id="abw-vertretung" className={feld} value={vertretung} onChange={(e) => setVertretung(e.target.value)}>
              <option value="">keine Vertretung</option>
              {team.filter((m) => normMail(m.email) !== normMail(person)).map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
            </select>
          </div>
          {fehler && <p className="text-sm text-status-critical">{fehler}</p>}
          <Button className="w-full" disabled={busy || !von || (!offenesEnde && !bis)} onClick={speichern}>
            {busy ? 'Speichert…' : 'Eintragen'}
          </Button>
        </div>

        {eintraege.length > 0 && (
          <div className="border-t border-border pt-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-1">Laufend und geplant</p>
            {eintraege.map((f) => (
              <div key={f.id} className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{nameVon(f.person_email)}</p>
                  <p className="text-xs text-muted-foreground">
                    {fmtDate(f.day)} bis {(f.until || f.day) >= BIS_AUF_WEITERES ? 'auf Weiteres' : fmtDate(f.until || f.day)}
                    {f.vertretung_email ? ` · Vertretung ${nameVon(f.vertretung_email)}` : ' · ohne Vertretung'}
                  </p>
                </div>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => ausfuehren(() => abwesenheitBeenden(f))}>
                  {f.day > todayIso() ? 'Löschen' : 'Beenden'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
