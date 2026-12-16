import React, { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PROJECT_TYPES, PROJECT_TYPE_ORDER, projectTypeOf } from '@/components/sprint/projectTypes';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import CockpitAuswahl from '@/components/projekt/CockpitAuswahl';
import ClientLinkStep from '@/components/crm/handover/ClientLinkStep';
import KundenAuswahl from '@/components/kunden/KundenAuswahl';
import CockpitFest from '@/components/sprint/assistent/CockpitFest';

export const NEW_CLIENT = '__new__';

// Support-Projekt = Dauerbehälter je Kunde (Entscheidung 28.10.2026): Titel fest wie beim
// automatischen Anlegen aus E-Mails, nicht bearbeitbar; genau eines je Kunde; kein Cockpit.
export const supportTitel = (kunde) => `Support — ${kunde}`;

// Prüft, ob der Rahmen vollständig ist — Grundlage für „Weiter"
export function rahmenValid(seed) {
  // Ein neuer Kunde zählt erst, wenn er über den Kunden-Baustein angelegt und mit sevDesk verknüpft ist
  const clientOk = Boolean(seed.client_id) && seed.client_id !== NEW_CLIENT;
  const sprintOk = seed.type !== 'sprint' || seed.sprint_target === 'neu' || Boolean(seed.existing_project_id);
  const supportOk = seed.type !== 'support' || !seed.support_vorhanden_id;
  return clientOk && Boolean(seed.type) && Boolean(seed.pm_email) && Boolean(seed.title?.trim()) && sprintOk && supportOk;
}

// Schritt 1 — Rahmen für alle Projekttypen. Füllt den Startkeim, aus dem alle
// weiteren Schritte lesen.
export default function StepRahmen({ seed, setSeed, clients: geladeneKunden = [], members = [], projects = [], onKundeAngelegt }) {
  const set = (patch) => setSeed((s) => ({ ...s, ...patch }));
  // Kunde aus dem Kunden-Baustein — bleibt sichtbar, bis ein anderer Kunde gewählt wird
  const [bausteinKunde, setBausteinKunde] = useState(null);
  const bausteinOffen = seed.client_id === NEW_CLIENT || (bausteinKunde && bausteinKunde.id === seed.client_id);
  const clients = bausteinKunde && !geladeneKunden.some((c) => c.id === bausteinKunde.id)
    ? [bausteinKunde, ...geladeneKunden]
    : geladeneKunden;
  const kundeUebernehmen = (c) => {
    setBausteinKunde(c);
    if (c?.sevdesk_contact_id) {
      set({ client_id: c.id, existing_project_id: '' });
      onKundeAngelegt?.(c);
    } else {
      set({ client_id: NEW_CLIENT, existing_project_id: '' });
    }
  };
  const clientProjects = projects.filter((p) => p.client_id === seed.client_id);
  // Folgesprint nur an laufende Sprintprojekte desselben Kunden
  const sprintProjekte = clientProjects.filter((p) => projectTypeOf(p) === 'sprint' && p.status !== 'abgeschlossen');
  const istFolge = seed.type === 'sprint' && seed.sprint_target === 'folge';
  const folgeWaehlen = (p) => set({ sprint_target: 'folge', existing_project_id: p.id, title: p.title, cockpit_id: '' });
  const supportId = seed.type === 'support'
    ? clientProjects.find((p) => projectTypeOf(p) === 'support' && p.status !== 'abgeschlossen')?.id
    : null;
  const kundenName = clients.find((c) => c.id === seed.client_id)?.name || '';
  const vorhandenSupport = seed.type === 'support'
    ? clientProjects.find((p) => projectTypeOf(p) === 'support' && p.status !== 'abgeschlossen') || null
    : null;
  // Support: Titel automatisch, vorhandenes Support-Projekt merken (sperrt „Weiter“)
  useEffect(() => {
    if (seed.type !== 'support') {
      if (seed.support_vorhanden_id) set({ support_vorhanden_id: '' });
      return;
    }
    const titel = kundenName ? supportTitel(kundenName) : '';
    const vorhandenId = vorhandenSupport?.id || '';
    if (seed.title !== titel || (seed.support_vorhanden_id || '') !== vorhandenId || seed.cockpit_id) {
      set({ title: titel, support_vorhanden_id: vorhandenId, cockpit_id: '' });
    }
  }, [seed.type, kundenName, vorhandenSupport?.id]);
  const { data: supportSprints = [] } = useQuery({
    queryKey: ['supportSprint', supportId],
    enabled: !!supportId,
    queryFn: () => base44.entities.Sprint.filter({ project_id: supportId }, '-created_date', 1),
  });

  return (
    <div className="space-y-5 max-w-xl">
      <div>
        <Label>Kunde *</Label>
        <KundenAuswahl
          clients={clients}
          value={seed.client_id}
          neuWert={NEW_CLIENT}
          onChange={(v) => { setBausteinKunde(null); set({ client_id: v, existing_project_id: '' }); }}
        />
        {bausteinOffen && (
          <div className="mt-3">
            <ClientLinkStep kunde="" deal={null} client={bausteinKunde} onClient={kundeUebernehmen} kontaktFelder />
          </div>
        )}
      </div>

      <div>
        <Label>Projekttyp *</Label>
        <Select value={seed.type} onValueChange={(v) => set({ type: v })}>
          <SelectTrigger><SelectValue placeholder="Typ wählen" /></SelectTrigger>
          <SelectContent>
            {/* Aus dem Cockpit: kein Support (eigenes Projekt je Kunde, ohne Cockpit), kein Intern (ohne Cockpit) */}
            {PROJECT_TYPE_ORDER.filter((k) => !seed.aus_cockpit || (k !== 'support' && k !== 'intern'))
              .map((k) => <SelectItem key={k} value={k}>{PROJECT_TYPES[k].label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label>Projektmanager *</Label>
        <Select value={seed.pm_email} onValueChange={(v) => set({ pm_email: v })}>
          <SelectTrigger><SelectValue placeholder="Projektmanager wählen" /></SelectTrigger>
          <SelectContent>
            {members.map((m) => (
              <SelectItem key={m.id} value={m.email}>{m.name || m.email}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {vorhandenSupport && (() => {
        const sprint = supportSprints[0];
        return (
          <div className="rounded border border-status-attention/40 bg-status-attention-surface px-3 py-2 text-sm text-status-attention">
            {kundenName || 'Der Kunde'} hat bereits ein Support-Projekt — je Kunde gibt es genau eines.
            Bitte dort über „Aufgabe hinzufügen“ ein Ticket anlegen:{' '}
            <Link className="underline font-semibold" to={sprint ? `/sprint/sprints/${sprint.id}` : '/sprint/projekte'}>{vorhandenSupport.title}</Link>
          </div>
        );
      })()}

      <div>
        <Label>{seed.type === 'regie' ? 'Auftragstitel *' : 'Projekttitel *'}</Label>
        {seed.type === 'support' ? (
          <>
            <Input value={seed.title || ''} readOnly disabled placeholder="Wird nach der Kundenwahl vergeben" />
            <p className="mt-1 text-xs text-muted-foreground">
              Der Titel wird automatisch vergeben. Was zu tun ist, kommt als Ticket ins Projekt („Aufgabe hinzufügen“).
            </p>
          </>
        ) : (
          <Input value={seed.title || ''} onChange={(e) => set({ title: e.target.value })} />
        )}
      </div>

      {seed.aus_cockpit && (
        <CockpitFest
          name={seed.cockpit_name}
          laufendeProjekte={clientProjects.filter((p) => p.status !== 'abgeschlossen' && projectTypeOf(p) !== 'support')}
        />
      )}

      {!seed.aus_cockpit && seed.type && seed.type !== 'intern' && seed.type !== 'support' && seed.client_id !== NEW_CLIENT && !istFolge && (
        <CockpitAuswahl
          customer={clients.find((c) => c.id === seed.client_id)?.name}
          value={seed.cockpit_id || ''}
          onChange={(v) => set({ cockpit_id: v })}
        />
      )}

      {seed.type === 'sprint' && !seed.aus_cockpit && (
        <div className="space-y-3 rounded border border-muted p-4">
          <div className="flex flex-wrap gap-4">
            {[
              { value: 'neu', label: 'Neues Projekt' },
              { value: 'folge', label: 'Folgesprint zu bestehendem Projekt' },
            ].map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm text-foreground">
                <input
                  type="radio" name="sprint_target" value={o.value}
                  checked={(seed.sprint_target || 'neu') === o.value}
                  onChange={() => set(o.value === 'folge'
                    ? { sprint_target: 'folge', existing_project_id: '', cockpit_id: '' }
                    : { sprint_target: 'neu', existing_project_id: '' })}
                />
                {o.label}
              </label>
            ))}
          </div>
          {(seed.sprint_target || 'neu') === 'neu' && sprintProjekte.length > 0 && (
            <div className="rounded border border-status-attention/40 bg-status-attention-surface px-3 py-2 text-sm text-status-attention space-y-1.5">
              <p>{kundenName || 'Der Kunde'} hat bereits ein laufendes Projekt. Ist das eine weitere Phase davon?</p>
              <div className="flex flex-wrap gap-2">
                {sprintProjekte.map((p) => (
                  <button key={p.id} type="button" onClick={() => folgeWaehlen(p)}
                    className="rounded border border-current px-2 py-0.5 text-xs font-semibold hover:bg-white/60">
                    Als Folgephase an „{p.title}“ anhängen
                  </button>
                ))}
              </div>
            </div>
          )}
          {seed.sprint_target === 'folge' && (
            <div>
              <Label>Bestehendes Projekt *</Label>
              <Select
                value={seed.existing_project_id || ''}
                onValueChange={(v) => { const p = sprintProjekte.find((x) => x.id === v); if (p) folgeWaehlen(p); }}
              >
                <SelectTrigger><SelectValue placeholder="Projekt des Kunden wählen" /></SelectTrigger>
                <SelectContent>
                  {sprintProjekte.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
                </SelectContent>
              </Select>
              {sprintProjekte.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">Für diesen Kunden gibt es kein laufendes Sprintprojekt.</p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  Die neue Phase kommt als eigener Sprint ins Projekt. Projekt-Cockpit und Projektakt bleiben dieselben, der Auftragswert wird dazugerechnet.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}