import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import {
  ladeDaten, berechneUebertrag, uebertragAnwenden, uebertragPatch, monatVon, protokollieren,
} from '../../shared/abrechnungUebertrag.js';
import { planFolgtAnweisung } from '../../shared/billingFollow.js';

// Monatsübertrag der Verrechnungsplanung (02.12.2026).
// Eingabe { aktion, ... }:
//   stand                                   → was der Lauf heute tun würde + Listen „Zu prüfen“, „Ruhend“,
//                                             offene Anweisungen aus Vormonaten (liest nur; jede angemeldete Person)
//   lauf            { probelauf }           → Regel 1 und 6 schreiben (täglicher Workflow ohne Person, sonst Führung);
//                                             probelauf: true schreibt nichts
//   ist_verrechnet  { plan_id, rechnung_id?, grund_text? } | { anweisung_id, rechnung_id }   (Führung)
//   doch_uebertragen { plan_id, grund_text? }                                              (Führung)
//   entfaellt       { plan_id | anweisung_id, grund, grund_text? }                          (Führung)
// Beträge, Rechnungen und sevDesk werden nie verändert. Jede Änderung steht im Änderungsprotokoll (AuditLog)
// mit altem und neuem Stand — darüber lässt sich jede Änderung zurückverfolgen.

async function istFuehrung(db, user) {
  if (user.role === 'admin') return true;
  const person = (await db.TeamMember.filter({ email: user.email }, 'name', 1))[0];
  return person?.system_role === 'gf' && person?.active !== false;
}

const SCHREIBEND = ['ist_verrechnet', 'doch_uebertragen', 'entfaellt'];

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    const body = await req.json().catch(() => ({}));
    const aktion = body.aktion || 'stand';
    const db = base44.asServiceRole.entities;
    const jetzt = new Date().toISOString();
    const monat = monatVon(new Date());

    // Ohne angemeldete Person darf nur der tägliche Lauf kommen (wie der sevDesk-Abgleich)
    if (!user && aktion !== 'lauf') return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user && (SCHREIBEND.includes(aktion) || (aktion === 'lauf' && !body.probelauf)) && !(await istFuehrung(db, user))) {
      return Response.json({ error: 'Nur Führungskräfte oder Admins dürfen das ändern' }, { status: 403 });
    }
    const wer = user?.email || 'Monatsübertrag (täglicher Lauf)';

    if (aktion === 'stand' || aktion === 'lauf') {
      const daten = await ladeDaten(db);
      const ergebnis = berechneUebertrag(daten, monat);
      if (aktion === 'stand' || body.probelauf) {
        // Probelauf aus dem Workflow: Ergebnis ins Änderungsprotokoll, weil der Lauf selbst keine Ausgabe zeigt
        if (aktion === 'lauf' && body.ergebnis_protokollieren) {
          const kurz = (l) => l.map((x) => [x.id, x.kunde, x.monat, x.betrag, x.grund || x.status, x.rechnung_nummer || x.hinweis || '']);
          await db.AuditLog.create({
            action: 'scenario_run', entity_type: 'MonthlyBillingPlan', entity_id: 'monatsuebertrag_probelauf', user_email: wer,
            details: `Probelauf ${monat}: summen ${JSON.stringify(ergebnis.summen)}, leer ${ergebnis.leer}`,
            new_value: JSON.stringify({
              nachziehen: kurz(ergebnis.nachziehen), uebertragen: kurz(ergebnis.uebertragen), pruefen: kurz(ergebnis.pruefen),
              ruhend: kurz(ergebnis.ruhend), anweisungen_offen: kurz(ergebnis.anweisungen_offen), anweisungen_pruefen: kurz(ergebnis.anweisungen_pruefen),
            }),
          }).catch(() => {});
        }
        return Response.json({ ok: true, probelauf: true, ...ergebnis });
      }
      const protokoll = await uebertragAnwenden(db, daten, ergebnis, { wer, jetzt });
      await db.AuditLog.create({
        action: 'update', entity_type: 'MonthlyBillingPlan', entity_id: 'monatsuebertrag', user_email: wer,
        details: `Monatsübertrag ${monat}: ${ergebnis.nachziehen.length} verrechnet nachgezogen, ${ergebnis.uebertragen.length} übertragen (${ergebnis.summen.uebertragen} € netto), ${ergebnis.pruefen.length + ergebnis.anweisungen_pruefen.length} zu prüfen, ${ergebnis.ruhend.length} ruhend.`,
      }).catch(() => {});
      return Response.json({ ok: true, probelauf: false, geschrieben: protokoll.length, ...ergebnis });
    }

    if (!SCHREIBEND.includes(aktion)) return Response.json({ error: `Unbekannte Aktion: ${aktion}` }, { status: 400 });
    const grundText = String(body.grund_text || '').slice(0, 500);
    const entscheidung = { pruefen_erledigt_am: jetzt, pruefen_erledigt_von: user.email, ...(grundText ? { pruefen_grund: grundText } : {}) };

    // ── Planung ─────────────────────────────────────────────────────────────
    if (body.plan_id) {
      const plan = (await db.MonthlyBillingPlan.filter({ id: body.plan_id }, 'id', 1))[0];
      if (!plan) return Response.json({ error: 'Planung nicht gefunden' }, { status: 404 });
      if (['invoiced', 'cancelled'].includes(plan.billing_status)) {
        return Response.json({ error: 'Die Planung ist schon abgeschlossen — bitte neu laden' }, { status: 409 });
      }
      const vorher = { planning_month: plan.planning_month, billing_status: plan.billing_status, linked_invoice_id: plan.linked_invoice_id || null, postponed_from_month: plan.postponed_from_month || null };
      let patch;
      if (aktion === 'ist_verrechnet') {
        patch = { billing_status: 'invoiced', ...entscheidung };
        if (body.rechnung_id) {
          const r = (await db.InvoiceRecord.filter({ id: body.rechnung_id }, 'id', 1))[0];
          if (!r) return Response.json({ error: 'Rechnung nicht gefunden' }, { status: 404 });
          patch.linked_invoice_id = r.id;
        }
      } else if (aktion === 'doch_uebertragen') {
        if (!(plan.planning_month < monat)) return Response.json({ error: 'Die Planung liegt nicht in einem Vormonat' }, { status: 409 });
        patch = { ...uebertragPatch(plan, monat, jetzt), ...entscheidung };
      } else {
        const grund = String(body.grund || '').trim();
        if (!grund) return Response.json({ error: 'Bitte einen Grund angeben' }, { status: 400 });
        patch = { billing_status: 'cancelled', entfaellt_grund: grund.slice(0, 500), ...entscheidung };
      }
      await db.MonthlyBillingPlan.update(plan.id, patch);
      const protokoll = [{ entity: 'MonthlyBillingPlan', id: plan.id, aktion, vorher, nachher: patch, text: `${plan.planned_amount_net} € netto · ${plan.planning_month}` }];
      // Eine Entwurfs-Anweisung zieht beim Übertrag mit — wie beim händischen Verschieben
      if (aktion === 'doch_uebertragen' && plan.linked_billing_instruction_id) {
        const a = (await db.BillingInstruction.filter({ id: plan.linked_billing_instruction_id }, 'id', 1))[0];
        if (a && a.status === 'draft') {
          await db.BillingInstruction.update(a.id, { planned_invoice_date: `${monat}-01` });
          protokoll.push({ entity: 'BillingInstruction', id: a.id, aktion: 'entwurf_mitgezogen', vorher: { planned_invoice_date: a.planned_invoice_date }, nachher: { planned_invoice_date: `${monat}-01` }, text: `${a.customer_name || ''}` });
        }
      }
      await protokollieren(db, protokoll, user.email);
      return Response.json({ ok: true });
    }

    // ── Anweisung ───────────────────────────────────────────────────────────
    if (body.anweisung_id) {
      const a = (await db.BillingInstruction.filter({ id: body.anweisung_id }, 'id', 1))[0];
      if (!a) return Response.json({ error: 'Anweisung nicht gefunden' }, { status: 404 });
      if (!['draft', 'ready_for_backoffice', 'sent_to_backoffice', 'blocked'].includes(a.status)) {
        return Response.json({ error: 'Die Anweisung ist nicht mehr offen — bitte neu laden' }, { status: 409 });
      }
      const vorher = { status: a.status, linked_invoice_id: a.linked_invoice_id || null, sevdesk_invoice_id: a.sevdesk_invoice_id || null, internal_note: a.internal_note || null };
      let patch;
      if (aktion === 'ist_verrechnet') {
        if (!body.rechnung_id) return Response.json({ error: 'Rechnung fehlt' }, { status: 400 });
        const r = (await db.InvoiceRecord.filter({ id: body.rechnung_id }, 'id', 1))[0];
        if (!r) return Response.json({ error: 'Rechnung nicht gefunden' }, { status: 404 });
        if (r.payment_status === 'cancelled' || r.payment_status === 'draft') {
          return Response.json({ error: 'Die Rechnung ist storniert oder noch Entwurf' }, { status: 409 });
        }
        // Eine Rechnung gehört zu höchstens einer Anweisung
        const andere = [
          ...await db.BillingInstruction.filter({ linked_invoice_id: r.id }, 'id', 10),
          ...(r.sevdesk_id ? await db.BillingInstruction.filter({ sevdesk_invoice_id: String(r.sevdesk_id) }, 'id', 10) : []),
        ].filter((x) => x.id !== a.id && x.status !== 'cancelled');
        if (andere.length) return Response.json({ error: `Die Rechnung ${r.invoice_number || ''} hängt schon an einer anderen Anweisung` }, { status: 409 });
        const status = r.payment_status === 'paid' ? 'paid' : 'invoice_created';
        patch = {
          status, linked_invoice_id: r.id,
          ...(r.sevdesk_id ? { sevdesk_invoice_id: String(r.sevdesk_id), sevdesk_invoice_url: `https://my.sevdesk.de/#/fi/${r.sevdesk_id}` } : {}),
          ...(a.invoice_created_at ? {} : { invoice_created_at: r.invoice_date ? `${r.invoice_date}T00:00:00.000Z` : jetzt }),
        };
      } else if (aktion === 'entfaellt') {
        const grund = String(body.grund || '').trim();
        if (!grund) return Response.json({ error: 'Bitte einen Grund angeben' }, { status: 400 });
        const notiz = `Entfällt (${jetzt.slice(0, 10)}, ${user.email}): ${grund}`.slice(0, 600);
        patch = { status: 'cancelled', internal_note: a.internal_note ? `${a.internal_note}\n${notiz}` : notiz };
      } else {
        return Response.json({ error: 'Für Anweisungen gibt es keinen Übertrag' }, { status: 400 });
      }
      await db.BillingInstruction.update(a.id, patch);
      await planFolgtAnweisung(db, a.id, patch.status, a.status);
      await protokollieren(db, [{ entity: 'BillingInstruction', id: a.id, aktion, vorher, nachher: patch, text: `${a.customer_name || ''} · ${a.instruction_amount_net} € netto` }], user.email);
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'plan_id oder anweisung_id fehlt' }, { status: 400 });
  } catch (error) {
    console.error(error?.message, error?.stack);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
