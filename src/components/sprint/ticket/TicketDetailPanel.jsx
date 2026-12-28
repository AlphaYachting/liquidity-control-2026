import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Mail, Archive, Repeat, Trash2, RotateCcw, ArrowRightLeft, Check, ChevronDown } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { base44 } from '@/api/base44Client';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import SprintTimerStart from '@/components/sprint/timer/SprintTimerStart';
import { projectTypeOf } from '@/components/sprint/projectTypes';
import TicketChecklist from '@/components/sprint/ticket/TicketChecklist';
import TicketLinks from '@/components/sprint/ticket/TicketLinks';
import KommentarStrang from '@/components/sprint/kommentare/KommentarStrang';
import { schreibeSystemEintrag } from '@/lib/sprint/systemComment';
import { useMeldeZeitKontext } from '@/lib/sprint/ZeitKontext';
import { ROLES, TICKET_STATUSES, TICKET_STATUS_LABELS, STATE_LABELS, fmtDate } from '@/components/sprint/sprintConfig';
import { RHYTHMUS_LABEL } from '@/components/sprint/paket/paketZaehler';
import { ARCHIV_GRUENDE, ARCHIV_GRUND_LABEL } from '@/lib/sprint/aktivFilter';
import { ticketBereinigen, darfBereinigen } from '@/lib/sprint/ticketBereinigen';
import { useZugriff } from '@/lib/useZugriff';
import { zustaendigeVon, zustaendigeAendern, zustaendigFelder, normMail, personVon, MAX_ZUSTAENDIGE } from '@/lib/sprint/zustaendige';
import SupportOhneZeitDialog from '@/components/sprint/SupportOhneZeitDialog';
import { WartetFelder } from '@/components/sprint/WartetDialog';
import { ticketStatusSetzen, RHYTHMUS_AUSWAHL } from '@/lib/sprint/routine';
import { supportOhneZeit } from '@/lib/sprint/supportErledigt';

const STATES = ['input', 'produktion', 'pruefung', 'kundenfeedback'];
const ORIGIN_LABEL = {
  pflicht: 'Pflichtaufgabe',
  addon: 'Zusatz',
  change_request: 'Change Request · nach Aufwand abrechenbar',
  support: 'Support',
};
const h1 = (v) => (v || 0).toLocaleString('de-AT', { maximumFractionDigits: 1 });
const kurz = (d) => (d ? fmtDate(d).slice(0, 6) : null);

// Feldbezeichnung im Panel — wie in den Formularen, nicht als Sektionslabel
const Feld = ({ children, htmlFor }) => (
  <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-[#555555]">{children}</label>
);

// Arbeitsplatz eines Tickets: Projektkontext (Projekt, Kunde, Etappe, Projektleitung) oben,
// darunter Zuständigkeit, Status, Phase, Plan gegen Ist, Inhalt, Checkliste, Verweise, Kommentare.
// Wer über „Mein Tag“ oder die Suche direkt in eine Aufgabe springt, sieht sofort, wohin sie gehört.
// `nichtModal`: Die Seite dahinter bleibt bedienbar (kein Abdunkeln, Klick daneben schließt nicht) —
// so lässt sich in „Mein Tag" von Aufgabe zu Aufgabe wechseln, ohne die Liste zu verlassen.
export default function TicketDetailPanel({ ticket, members = [], open, onOpenChange, onSaved, nichtModal = false }) {
  const [form, setForm] = useState(ticket || {});
  const [saving, setSaving] = useState(false);
  const [speicherFehler, setSpeicherFehler] = useState('');
  // Support-Ticket ohne Zeit auf „erledigt“: erst Zeit oder Grund (21.10.2026)
  const [ohneZeit, setOhneZeit] = useState(null);

  useEffect(() => {
    const z = zustaendigeVon(ticket);
    setForm({ ...(ticket || {}), zustaendige: z, zustaendigeStart: z });
    setSpeicherFehler('');
  }, [ticket?.id, open]);

  const { data: gebucht = 0 } = useQuery({
    enabled: Boolean(open && ticket?.id),
    queryKey: ['ticketHours', ticket?.id],
    queryFn: async () => {
      const rows = await base44.entities.TimeEntry.filter({ ticket_id: ticket.id }, '-entry_date', 500);
      return rows.reduce((s, r) => s + (r.hours || 0), 0);
    },
  });

  useMeldeZeitKontext(
    { project_id: ticket?.project_id, ticket_id: ticket?.id, quelle: 'aufgabe' },
    Boolean(open && ticket?.id),
  );

  // Archivieren / Routine beenden: Projektverantwortliche, Führungskräfte und Admins (Entscheidung 05.10.2026,
  // gleiche Regel wie der Server und „Aufgaben bereinigen“). Löschen: nur Admins.
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => base44.auth.me(), enabled: Boolean(open) });
  const zugriff = useZugriff();
  const { data: kontext } = useQuery({
    queryKey: ['ticketKontext', ticket?.milestone_id, ticket?.project_id],
    enabled: Boolean(open && ticket?.id),
    queryFn: async () => {
      const milestone = ticket.milestone_id
        ? await base44.entities.Milestone.get(ticket.milestone_id).catch(() => null)
        : null;
      let projectId = ticket.project_id;
      if (!projectId && milestone?.sprint_id) {
        const sprint = await base44.entities.Sprint.get(milestone.sprint_id).catch(() => null);
        projectId = sprint?.project_id;
      }
      const project = projectId ? await base44.entities.Project.get(projectId).catch(() => null) : null;
      const client = project?.client_id ? await base44.entities.Client.get(project.client_id).catch(() => null) : null;
      return { milestone, project, client };
    },
  });
  const projekt = kontext?.project || null;
  // Ziele für „In anderes Projekt verschieben“: laufende Projekte desselben Kunden
  const { data: kundenProjekte = [] } = useQuery({
    queryKey: ['ticketVerschiebenZiele', projekt?.client_id],
    enabled: Boolean(open && projekt?.client_id),
    staleTime: 60 * 1000,
    queryFn: () => base44.entities.Project.filter({ client_id: projekt.client_id, status: { $ne: 'abgeschlossen' } }, 'title', 100),
  });
  const [zielProjekt, setZielProjekt] = useState('');
  const [aktion, setAktion] = useState(null);
  const [grund, setGrund] = useState('nicht_mehr_relevant');
  const [pruefung, setPruefung] = useState(null);
  const [bestaetigt, setBestaetigt] = useState(false);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => { setAktion(null); setPruefung(null); setBestaetigt(false); setFehler(''); setZielProjekt(''); }, [ticket?.id, open]);

  if (!ticket) return null;

  const darf = darfBereinigen(me, projekt) || (!!me && zugriff.darf('fuehrung'));
  const istAdmin = me?.role === 'admin';
  const archiviert = !!ticket.archiviert;

  // Kundenwunsch zur Prüfung (Meeting-Import, Variante A 28.10.2026): nur Projektleitung,
  // Führung und Admin entscheiden, ob die Aufgabe als Change Request geführt wird.
  const crEntscheiden = async (alsChangeRequest) => {
    setFehler('');
    setLaeuft(true);
    try {
      await base44.entities.Ticket.update(ticket.id, {
        cr_pruefen: false,
        ...(alsChangeRequest ? { origin: 'change_request' } : {}),
      });
      await schreibeSystemEintrag({
        project_id: ticket.project_id,
        milestone_id: ticket.milestone_id,
        ticket_id: ticket.id,
        text: alsChangeRequest
          ? `Kundenwunsch geprüft: wird als Change Request geführt (${me?.email || ''}).`
          : `Kundenwunsch geprüft: im Auftrag enthalten, kein Change Request (${me?.email || ''}).`,
      });
      onSaved?.();
    } catch (e) {
      setFehler(e?.message || 'Entscheidung konnte nicht gespeichert werden');
    }
    setLaeuft(false);
  };

  const waehle = async (neu) => {
    setFehler('');
    setBestaetigt(false);
    setAktion(aktion === neu ? null : neu);
    if (neu === 'loeschen' && aktion !== neu) {
      setPruefung(null);
      try {
        const r = await ticketBereinigen('pruefen', [ticket.id]);
        setPruefung(r.tickets[0] || null);
      } catch (e) { setFehler(e.message); }
    }
  };

  const ausfuehren = async (name, grundWert) => {
    setLaeuft(true);
    setFehler('');
    try {
      const r = await ticketBereinigen(name, [ticket.id], grundWert);
      if (r.abgelehnt.length) {
        setFehler(r.abgelehnt[0].grund);
      } else {
        onSaved?.();
        onOpenChange(false);
      }
    } catch (e) {
      setFehler(e.message);
    }
    setLaeuft(false);
  };

  const verschieben = async () => {
    if (!zielProjekt) return;
    setLaeuft(true);
    setFehler('');
    try {
      const res = await base44.functions.invoke('ticketVerschieben', { ticket_id: ticket.id, ziel_project_id: zielProjekt });
      if (res?.data?.error) throw new Error(res.data.error);
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      setFehler(e?.response?.data?.error || e?.message || 'Verschieben fehlgeschlagen');
    }
    setLaeuft(false);
  };
  const verschiebeZiele = kundenProjekte.filter((p) => p.id !== ticket.project_id);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const plan = Number(form.target_hours) || 0;
  const pct = plan > 0 ? Math.min(100, Math.round((gebucht / plan) * 100)) : 0;

  // Zuständige nur speichern, wenn sie hier geändert wurden — sonst würde ein länger offenes
  // Fenster eine inzwischen von anderen geänderte Zuweisung überschreiben.
  const zustaendigeAlt = form.zustaendigeStart || zustaendigeVon(ticket);
  const zustaendigeNeu = form.zustaendige || zustaendigeAlt;
  const zustaendigeGeaendert = zustaendigeNeu.length !== zustaendigeAlt.length
    || zustaendigeNeu.some((e, i) => e !== zustaendigeAlt[i]);

  const faelligNeu = form.planned_for || '';
  const faelligGeaendert = faelligNeu !== (ticket.planned_for || '') && !(ticket.rhythmus && !faelligNeu);

  // Wiederkehrend (nur Retainer): einstellen und ändern dürfen Projektleitung, Führung und Admins
  // (Entscheidung 29.10.2026). Alle anderen sehen den Rhythmus nur.
  const istRetainer = !!projekt && projectTypeOf(projekt) === 'container';
  const darfRhythmus = istRetainer && darf && !archiviert;
  const rhythmusNeu = form.rhythmus || null;
  const rhythmusGeaendert = darfRhythmus && rhythmusNeu !== (ticket.rhythmus || null);
  const rhythmusOptionen = ticket.rhythmus && !RHYTHMUS_AUSWAHL.some((r) => r.value === ticket.rhythmus)
    ? [...RHYTHMUS_AUSWAHL, { value: ticket.rhythmus, label: RHYTHMUS_LABEL[ticket.rhythmus] || ticket.rhythmus }]
    : RHYTHMUS_AUSWAHL;

  // Speichern mit sichtbarer Fehlermeldung — vorher blieb der Knopf bei einem Fehler stumm hängen
  const speichern = async ({ zeitGeprueft = false } = {}) => {
    setSaving(true);
    setSpeicherFehler('');
    try {
      if (!zeitGeprueft && form.status === 'erledigt' && ticket.status !== 'erledigt') {
        const pruef = await supportOhneZeit(ticket);
        if (pruef) {
          setOhneZeit({ ticket, project: pruef.project });
          setSaving(false);
          return;
        }
      }
      // „Wartet“ braucht die Angabe, auf wen — sonst kann niemand nachfassen (28.12.2026)
      if (form.status === 'wartet' && ticket.status !== 'wartet' && !form.wartet_auf) {
        setSpeicherFehler('Bitte angeben, auf wen gewartet wird.');
        setSaving(false);
        return;
      }
      // Wiederkehrend braucht einen Termin — von ihm aus läuft der Rhythmus
      if (rhythmusGeaendert && rhythmusNeu && !(form.planned_for || ticket.planned_for)) {
        setSpeicherFehler('Für eine wiederkehrende Aufgabe bitte „Fällig am“ setzen — von diesem Termin aus läuft der Rhythmus.');
        setSaving(false);
        return;
      }
      await speichernAusfuehren();
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      setSpeicherFehler(e?.response?.data?.detail || e?.response?.data?.message || e?.message || 'Speichern fehlgeschlagen');
    } finally {
      setSaving(false);
    }
  };

  const speichernAusfuehren = async () => {
    const statusGeaendert = form.status !== ticket.status;
    // Rhythmus neu gesetzt oder geändert: der Fälligkeitstermin wird zum Anker der Routine
    const anker = form.planned_for || ticket.planned_for || null;
    const rhythmusFelder = rhythmusGeaendert
      ? (rhythmusNeu ? { rhythmus: rhythmusNeu, rhythmus_anker: anker } : { rhythmus: null, rhythmus_anker: null })
      : {};
    // Status läuft nicht mehr über das direkte Update, sondern über ticketStatusSetzen —
    // nur dort entsteht bei Routinen die Folgeinstanz (29.10.2026).
    await base44.entities.Ticket.update(ticket.id, {
      title: form.title,
      description: form.description || '',
      checklist: form.checklist || [],
      links: form.links || [],
      role: form.role,
      milestone_state: form.milestone_state,
      target_hours: plan || undefined,
      // Fälligkeit: bei Routinen bleibt der nächste Termin stehen, wenn das Feld geleert wird
      ...(faelligGeaendert ? { planned_for: form.planned_for || null } : {}),
      ...rhythmusFelder,
      // Wartet schon länger: Angaben nur ergänzen, das „seit wann“ bleibt
      ...(form.status === 'wartet' && !statusGeaendert
        && ((form.wartet_auf || '') !== (ticket.wartet_auf || '') || (form.wartet_worauf || '') !== (ticket.wartet_worauf || ''))
        ? { wartet_auf: form.wartet_auf || null, wartet_worauf: form.wartet_worauf || '' } : {}),
    });
    if (zustaendigeGeaendert) await zustaendigeAendern(ticket.id, { setzen: zustaendigeNeu });
    if (statusGeaendert) {
      await ticketStatusSetzen({
        ...ticket,
        title: form.title,
        description: form.description || '',
        checklist: form.checklist || [],
        role: form.role,
        milestone_state: form.milestone_state,
        target_hours: plan || ticket.target_hours,
        ...(faelligGeaendert ? { planned_for: form.planned_for || null } : {}),
        ...rhythmusFelder,
        ...zustaendigFelder(zustaendigeNeu),
      }, form.status, { wartet: { auf: form.wartet_auf, worauf: (form.wartet_worauf || '').trim() } });
    }
    if (statusGeaendert) {
      await schreibeSystemEintrag({
        project_id: ticket.project_id,
        milestone_id: ticket.milestone_id,
        ticket_id: ticket.id,
        text: `Status von „${ticket.status}" auf „${form.status}" gesetzt.`,
      });
    }
  };

  // Projektkontext: Projekt, Kunde, Etappe (nur Sprintprojekte), Projektleitung
  const etappe = kontext?.milestone || null;
  const kunde = kontext?.client || null;
  const istSprintProjekt = !!projekt && projectTypeOf(projekt) === 'sprint';
  const pm = projekt?.pm_email
    ? members.find((m) => m.email === projekt.pm_email) || { email: projekt.pm_email, name: projekt.pm_email }
    : null;
  const projektZiel = etappe?.sprint_id ? `/sprint/sprints/${etappe.sprint_id}` : null;
  const uebergabe = kurz(etappe?.handover_date || etappe?.planned_handover);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={!nichtModal}>
      <SheetContent
        className="w-full sm:max-w-xl overflow-y-auto"
        overlay={!nichtModal}
        onInteractOutside={nichtModal ? (e) => e.preventDefault() : undefined}
      >
        <SheetHeader className="space-y-0">
          <SheetTitle className="text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Aufgabe</SheetTitle>
        </SheetHeader>

        <div className="mt-2 space-y-5">
          <div className="space-y-2.5 border-b border-[#EEEEEE] pb-4">
            <Input
              aria-label="Titel der Aufgabe"
              value={form.title || ''}
              disabled={archiviert}
              onChange={(e) => set({ title: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && !archiviert) { e.preventDefault(); speichern(); } }}
              className="h-auto rounded border-transparent px-1.5 -mx-1.5 py-1 text-[20px] md:text-[20px] leading-[26px] font-bold shadow-none hover:border-border focus-visible:border-border"
            />
            {projekt && (
              <div className="flex flex-col gap-1 rounded bg-[#F7F7F7] px-3 py-2.5 text-[13px] text-[#555555]">
                {projektZiel ? (
                  <Link to={projektZiel} onClick={() => onOpenChange(false)} className="w-max font-semibold text-foreground hover:underline">
                    {projekt.title}
                  </Link>
                ) : (
                  <span className="font-semibold text-foreground">{projekt.title}</span>
                )}
                {kunde?.name && <span>{kunde.name}</span>}
                {istSprintProjekt && etappe && (
                  <span>
                    <Link to={`/sprint/milestones/${etappe.id}`} onClick={() => onOpenChange(false)} className="hover:text-foreground hover:underline">
                      Etappe {etappe.order} · {etappe.title}
                    </Link>
                    {uebergabe ? ` · Übergabe ${uebergabe}` : ''}
                  </span>
                )}
                <span>
                  Projektleitung{' '}
                  {pm ? <strong className="font-semibold text-foreground">{pm.name || pm.email}</strong> : 'nicht eingetragen'}
                </span>
              </div>
            )}
            {!archiviert && projekt && (
              <SprintTimerStart project={projekt} client={kunde} ticketId={ticket.id} variante="kompakt" label="Timer für diese Aufgabe" />
            )}
          </div>

          {archiviert && (
            <div className="rounded border border-border bg-muted px-3 py-2 text-sm flex items-center justify-between gap-3">
              <span>
                <span className="font-semibold">Archiviert</span>
                {ticket.archiviert_am ? ` am ${new Date(ticket.archiviert_am).toLocaleDateString('de-AT')}` : ''}
                {ticket.archiviert_von ? ` von ${ticket.archiviert_von}` : ''}
                {ticket.archiv_grund ? ` · ${ARCHIV_GRUND_LABEL[ticket.archiv_grund] || ticket.archiv_grund}` : ''}
              </span>
              {darf && (
                <Button size="sm" variant="outline" className="h-7 shrink-0" disabled={laeuft} onClick={() => ausfuehren('wiederherstellen')}>
                  <RotateCcw className="w-3.5 h-3.5 mr-1" /> Wiederherstellen
                </Button>
              )}
            </div>
          )}
          {ticket.cr_pruefen && !archiviert && (
            <div className="rounded border border-primary/40 bg-primary/5 px-3 py-2.5 text-sm space-y-2">
              <p>
                <span className="font-semibold">Neuer Kundenwunsch</span> — als Change Request führen?
                {ticket.cr_pruefen_begruendung ? <span className="block text-xs text-muted-foreground mt-0.5">{ticket.cr_pruefen_begruendung}</span> : null}
              </p>
              {darf ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="h-7" disabled={laeuft} onClick={() => crEntscheiden(true)}>Ja, Change Request</Button>
                  <Button size="sm" variant="outline" className="h-7" disabled={laeuft} onClick={() => crEntscheiden(false)}>Nein, im Auftrag</Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Wird von der Projektleitung geprüft.</p>
              )}
            </div>
          )}
          <fieldset disabled={archiviert} className="space-y-5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
              {ORIGIN_LABEL[ticket.origin] || ticket.origin}
            </span>
            {ticket.customer_name && (
              <span className="text-xs text-muted-foreground">{ticket.customer_name}</span>
            )}
            {ticket.rhythmus && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                Routine · {RHYTHMUS_LABEL[ticket.rhythmus] || ticket.rhythmus}
              </span>
            )}
            {ticket.source_thread_id && (
              <Button asChild size="sm" variant="outline" className="h-7 gap-1.5 text-xs">
                <Link to={`/crm/emails?thread=${ticket.source_thread_id}`}>
                  <Mail className="w-3.5 h-3.5" /> Kundenkonversation öffnen
                </Link>
              </Button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
            <div>
              <Feld>Zuständig</Feld>
              {/* Gleiches Auswahlfeld wie bisher — beim Aufklappen mit Häkchen, bis zu vier Personen */}
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="flex h-9 w-full items-center justify-between whitespace-nowrap rounded-lg border border-input bg-transparent px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="truncate">
                    {zustaendigeNeu.length
                      ? zustaendigeNeu.map((e) => personVon(e, members).name).join(', ')
                      : 'nicht zugewiesen'}
                  </span>
                  <ChevronDown className="h-4 w-4 opacity-50 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto min-w-[var(--radix-dropdown-menu-trigger-width)]">
                  {members.map((m) => {
                    const key = normMail(m.email);
                    const gewaehlt = zustaendigeNeu.includes(key);
                    const voll = !gewaehlt && zustaendigeNeu.length >= MAX_ZUSTAENDIGE;
                    return (
                      <DropdownMenuItem
                        key={m.email}
                        disabled={voll}
                        onSelect={(e) => {
                          e.preventDefault();
                          set({ zustaendige: gewaehlt ? zustaendigeNeu.filter((x) => x !== key) : [...zustaendigeNeu, key] });
                        }}
                      >
                        <span className="flex-1">{m.name}</span>
                        {gewaehlt && <Check className="h-4 w-4" />}
                      </DropdownMenuItem>
                    );
                  })}
                  <DropdownMenuItem onSelect={() => set({ zustaendige: [] })} className="text-muted-foreground">
                    nicht zugewiesen
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div>
              <Feld>Status</Feld>
              <Select value={form.status || 'offen'} onValueChange={(v) => set({ status: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TICKET_STATUSES.map((s) => <SelectItem key={s} value={s}>{TICKET_STATUS_LABELS[s]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {form.status === 'wartet' && (
              <div className="col-span-2">
                <Feld>Wartet auf</Feld>
                <WartetFelder
                  auf={form.wartet_auf || ''}
                  worauf={form.wartet_worauf}
                  onAuf={(v) => set({ wartet_auf: v })}
                  onWorauf={(v) => set({ wartet_worauf: v })}
                />
                <p className="mt-1 text-xs text-muted-foreground">Nach fünf Arbeitstagen erinnert „Mein Tag“ ans Nachfassen.</p>
              </div>
            )}
            <div className="col-span-2">
              <Feld htmlFor="aufgabe-faellig">Fällig am</Feld>
              <Input
                id="aufgabe-faellig"
                type="date"
                className="w-[200px]"
                value={form.planned_for || ''}
                onChange={(e) => set({ planned_for: e.target.value })}
              />
              {ticket.rhythmus && (
                <p className="mt-1 text-xs text-muted-foreground">Routine · nächster Durchlauf. Leeren ist nicht möglich.</p>
              )}
            </div>
            {darfRhythmus && (
              <div className="col-span-2">
                <Feld>Wiederkehrend</Feld>
                <Select value={form.rhythmus || 'keiner'} onValueChange={(v) => set({ rhythmus: v === 'keiner' ? null : v })}>
                  <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="keiner">nicht wiederkehrend</SelectItem>
                    {rhythmusOptionen.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nach dem Erledigen entsteht sofort die nächste Runde — der Termin läuft im Rhythmus ab „Fällig am“ weiter.
                </p>
              </div>
            )}
            <div>
              <Feld>Phase</Feld>
              <Select value={form.milestone_state || 'produktion'} onValueChange={(v) => set({ milestone_state: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATES.map((s) => <SelectItem key={s} value={s}>{STATE_LABELS[s]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Feld>Rolle</Feld>
              <Select value={form.role || ''} onValueChange={(v) => set({ role: v })}>
                <SelectTrigger><SelectValue placeholder="Rolle wählen" /></SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Feld>Stunden</Feld>
            <div className="flex items-center gap-3">
              <Input type="number" step="0.5" className="h-8 w-24" value={form.target_hours ?? ''}
                onChange={(e) => set({ target_hours: e.target.value })} placeholder="Plan" />
              <div className="flex-1">
                <p className="text-xs font-semibold">{h1(gebucht)} von {h1(plan)} h gebucht</p>
                <div className="mt-1 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full bg-foreground" style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div>
            <Feld htmlFor="aufgabe-beschreibung">Beschreibung</Feld>
            <Textarea id="aufgabe-beschreibung" rows={5} value={form.description || ''} onChange={(e) => set({ description: e.target.value })}
              placeholder="Was ist zu tun, worauf kommt es an?" />
          </div>

          <div>
            <Feld>Checkliste</Feld>
            <TicketChecklist items={form.checklist || []} onChange={(checklist) => set({ checklist })} />
          </div>

          <div>
            <Feld>Verweise</Feld>
            <TicketLinks items={form.links || []} onChange={(links) => set({ links })} />
          </div>

          <div>
            <Feld>Kommentare & Notizen</Feld>
            <KommentarStrang projectId={ticket.project_id} ticketId={ticket.id} milestoneId={ticket.milestone_id} compact />
          </div>

          </fieldset>

          {/* Speichern bleibt beim Scrollen unten sichtbar — lange Beschreibungen schoben den Knopf aus dem Blick */}
          <div className="sticky bottom-0 -mx-6 px-6 py-3 bg-background border-t border-border z-10 space-y-2">
            {speicherFehler && <p className="text-xs text-status-critical">Nicht gespeichert: {speicherFehler}</p>}
            <div className="flex gap-2">
              {!archiviert && <Button onClick={speichern} disabled={saving}>{saving ? 'Speichert…' : 'Speichern'}</Button>}
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>Schließen</Button>
            </div>
          </div>

          {darf && !archiviert && (
            <div className="border-t border-border pt-4 pb-4 space-y-3">
              <Feld>Weitere Aktionen</Feld>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="rounded" onClick={() => waehle('archivieren')}>
                  <Archive className="w-3.5 h-3.5 mr-1" /> Archivieren
                </Button>
                {ticket.rhythmus && ticket.status !== 'erledigt' && (
                  <Button size="sm" variant="outline" className="rounded" onClick={() => waehle('routine')}>
                    <Repeat className="w-3.5 h-3.5 mr-1" /> Routine beenden
                  </Button>
                )}
                {!ticket.rhythmus && verschiebeZiele.length > 0 && (
                  <Button size="sm" variant="outline" className="rounded" onClick={() => waehle('verschieben')}>
                    <ArrowRightLeft className="w-3.5 h-3.5 mr-1" /> In anderes Projekt verschieben
                  </Button>
                )}
                {istAdmin && (
                  <Button size="sm" variant="outline" className="rounded text-red-700 border-red-200 hover:bg-red-50" onClick={() => waehle('loeschen')}>
                    <Trash2 className="w-3.5 h-3.5 mr-1" /> Löschen
                  </Button>
                )}
              </div>

              {aktion === 'archivieren' && (
                <div className="rounded border border-border p-3 space-y-2">
                  <p className="text-sm">Die Aufgabe verschwindet aus allen Listen. Gebuchte Zeiten bleiben unverändert; wiederherstellen ist jederzeit möglich.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={grund} onValueChange={setGrund}>
                      <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {ARCHIV_GRUENDE.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button size="sm" disabled={laeuft} onClick={() => ausfuehren('archivieren', grund)}>Archivieren</Button>
                  </div>
                </div>
              )}

              {aktion === 'verschieben' && (
                <div className="rounded border border-border p-3 space-y-2">
                  <p className="text-sm">Die Aufgabe wandert samt gebuchten Zeiten und Kommentaren in ein anderes Projekt desselben Kunden. Bereits abgerechnete Zeiten verhindern das Verschieben.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={zielProjekt} onValueChange={setZielProjekt}>
                      <SelectTrigger className="h-8 w-72"><SelectValue placeholder="Zielprojekt wählen" /></SelectTrigger>
                      <SelectContent>
                        {verschiebeZiele.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button size="sm" disabled={!zielProjekt || laeuft} onClick={verschieben}>Verschieben</Button>
                  </div>
                </div>
              )}

              {aktion === 'routine' && (
                <div className="rounded border border-border p-3 space-y-2">
                  <p className="text-sm">Es wird kein weiterer Durchlauf erzeugt. Dieser offene Durchlauf wird archiviert, erledigte Durchläufe bleiben als Leistungsnachweis erhalten.</p>
                  <Button size="sm" disabled={laeuft} onClick={() => ausfuehren('routine_beenden')}>Routine beenden</Button>
                </div>
              )}

              {aktion === 'loeschen' && (
                <div className="rounded border border-red-200 p-3 space-y-2">
                  {!pruefung && !fehler && <p className="text-sm text-muted-foreground">Prüfe Verknüpfungen …</p>}
                  {pruefung && !pruefung.loeschbar && (
                    <p className="text-sm">Nicht löschbar: {pruefung.grund_nicht_loeschbar}. Bitte archivieren.</p>
                  )}
                  {pruefung?.loeschbar && (
                    <>
                      <label className="flex items-start gap-2 text-sm cursor-pointer select-none">
                        <input type="checkbox" className="mt-0.5" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
                        Diese Aufgabe endgültig löschen. Das lässt sich nicht rückgängig machen.
                      </label>
                      <Button size="sm" variant="destructive" disabled={!bestaetigt || laeuft} onClick={() => ausfuehren('loeschen')}>
                        Endgültig löschen
                      </Button>
                    </>
                  )}
                </div>
              )}

              {fehler && <p className="text-sm text-red-700">{fehler}</p>}
            </div>
          )}
          {!(darf && !archiviert) && <div className="pb-4" />}
        </div>
        {/* Im SheetContent, damit Klicks im Dialog das Panel nicht schließen */}
        <SupportOhneZeitDialog
          offen={ohneZeit}
          onCancel={() => setOhneZeit(null)}
          onConfirm={async () => {
            setOhneZeit(null);
            await speichern({ zeitGeprueft: true });
          }}
        />
      </SheetContent>
    </Sheet>
  );
}