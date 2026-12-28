import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { KARTE, Titel } from '@/components/sprint/heute/MeinTagBausteine';
import { RITTLER, STATUS_COLORS, fmtDate } from '@/components/sprint/sprintConfig';
import { gruppiereNachfassen, nachfassEntwurf, WARTET_AUF_LABEL } from '@/lib/sprint/nachfassen';

const knopf = 'h-9 px-3 rounded border border-[#d4d4d4] bg-white text-[12.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-50';

// Entwurf ansehen, ändern, kopieren oder im eigenen Mailprogramm öffnen — verschickt wird von Hand.
function EntwurfDialog({ entwurf, onClose, onNachgefasst }) {
  const [daten, setDaten] = useState(entwurf);
  const { toast } = useToast();
  const set = (k) => (e) => setDaten((d) => ({ ...d, [k]: e.target.value }));
  const kopieren = async () => {
    try {
      await navigator.clipboard.writeText(daten.text);
      toast({ description: 'Text kopiert.' });
    } catch (_) {
      toast({ variant: 'destructive', description: 'Kopieren nicht möglich — bitte den Text markieren.' });
    }
  };
  const mailto = `mailto:${encodeURIComponent(daten.an)}?subject=${encodeURIComponent(daten.betreff)}&body=${encodeURIComponent(daten.text)}`;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>E-Mail-Entwurf zum Nachfassen</DialogTitle>
          <DialogDescription>Bitte prüfen und selbst verschicken — die App sendet nichts.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Input aria-label="Empfänger" placeholder="Empfänger (beim Kunden ist keine Adresse hinterlegt)" value={daten.an} onChange={set('an')} />
          <Input aria-label="Betreff" value={daten.betreff} onChange={set('betreff')} />
          <Textarea aria-label="Text" rows={12} value={daten.text} onChange={set('text')} />
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild><a href={mailto}>Im Mailprogramm öffnen</a></Button>
            <Button variant="outline" onClick={kopieren}>Text kopieren</Button>
            <Button variant="outline" onClick={onNachgefasst}>Verschickt, als nachgefasst merken</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function MeinTagNachfassen({ tickets, projectById, clientById, projektName, heute, absender, onOeffnen, onFertig }) {
  const [entwurf, setEntwurf] = useState(null);
  const [busy, setBusy] = useState('');
  const { toast } = useToast();
  if (!tickets.length) return null;
  const gruppen = gruppiereNachfassen(tickets);

  const nachgefasst = async (g) => {
    setBusy(g.key);
    try {
      await Promise.all(g.tickets.map((t) => base44.entities.Ticket.update(t.id, { nachgefasst_am: heute })));
      toast({ description: 'Gemerkt — in fünf Arbeitstagen erscheint es wieder, falls nichts gekommen ist.' });
      setEntwurf(null);
      onFertig?.();
    } catch (e) {
      toast({ variant: 'destructive', description: `Nicht gespeichert: ${e?.message || e}` });
    }
    setBusy('');
  };

  return (
    <div className={KARTE}>
      <Titel farbe={STATUS_COLORS.attention} className="mb-1">Nachfassen ({gruppen.length})</Titel>
      <p className="text-[12.5px] mb-1" style={{ color: RITTLER.textSecondary }}>
        Hier wartet ihr seit mindestens fünf Arbeitstagen auf eine Antwort.
      </p>
      {gruppen.map((g) => {
        const project = projectById[g.projectId];
        const client = project ? clientById[project.client_id] : null;
        return (
          <div key={g.key} className="flex flex-wrap items-center gap-2 py-2 border-b border-border last:border-0">
            <div className="flex-1 min-w-[220px]">
              <p className="text-sm font-semibold" style={{ color: RITTLER.black }}>{projektName(project)}</p>
              <p className="text-[12.5px]" style={{ color: RITTLER.textSecondary }}>
                Wartet auf {WARTET_AUF_LABEL[g.auf] || g.auf} seit {fmtDate(g.seit)}
              </p>
              {g.tickets.map((t) => (
                <button key={t.id} type="button" onClick={() => onOeffnen(t)} className="block max-w-full text-left text-[12.5px] truncate hover:underline" style={{ color: RITTLER.black }}>
                  {t.title}{t.wartet_worauf ? ` — ${t.wartet_worauf}` : ''}
                </button>
              ))}
            </div>
            {g.auf === 'kunde' && (
              <button type="button" className={knopf} onClick={() => setEntwurf({ gruppe: g, ...nachfassEntwurf({ gruppe: g, project, client, absender }) })}>
                E-Mail-Entwurf
              </button>
            )}
            <button type="button" className={knopf} disabled={busy === g.key} onClick={() => nachgefasst(g)}>Nachgefasst</button>
          </div>
        );
      })}
      {entwurf && (
        <EntwurfDialog key={entwurf.gruppe.key} entwurf={entwurf} onClose={() => setEntwurf(null)} onNachgefasst={() => nachgefasst(entwurf.gruppe)} />
      )}
    </div>
  );
}
