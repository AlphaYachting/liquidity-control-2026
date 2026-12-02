// Monatsübertrag der Verrechnungsplanung (02.12.2026).
//
// Eine Planung (MonthlyBillingPlan), deren Monat vorbei ist und die nicht verrechnet wurde,
// darf nicht still verschwinden. Bevor sie in den laufenden Monat wandert, wird gegen die
// Rechnungen geprüft — sonst würde Geld doppelt erwartet, das längst in sevDesk verrechnet ist.
//
// Reihenfolge je Planung (Betrag > 0, Monat vor dem laufenden), die erste Regel entscheidet:
//   1  verknüpfte Anweisung verrechnet/bezahlt        → Status „verrechnet“ nachziehen
//   2  Status „on hold“                               → bleibt, Liste „Ruhend“
//   3  Auftrag voll verrechnet                        → „Zu prüfen“
//   4  alle Auftragsbestätigungen abgeschlossen       → „Zu prüfen“
//   5  freie Rechnung über denselben Betrag           → „Zu prüfen“
//   6  sonst                                          → Übertrag in den laufenden Monat
// Regeln 3–5 gelten nicht mehr, sobald ein Mensch den Fall entschieden hat (pruefen_erledigt_am).
//
// Geschrieben werden nur Status, Monat und die Übertragsfelder. Beträge, Rechnungen und sevDesk
// bleiben unberührt; Anweisungen werden nur umdatiert, wenn sie Entwurf sind und an einer
// übertragenen Planung hängen (wie beim händischen Verschieben).

import { alleSeiten, VERRECHNET } from './billingFollow.js';

export const OFFENE_ANWEISUNG = ['draft', 'ready_for_backoffice', 'sent_to_backoffice'];
const ZEITZONE = 'Europe/Vienna';

const num = (v) => Number(v) || 0;
const rund = (v) => Math.round(num(v) * 100) / 100;
const eur = (v) => new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' }).format(rund(v));
const datumDe = (d) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—');

// Laufender Monat in Wien (YYYY-MM)
export function monatVon(datum = new Date()) {
  const teile = new Intl.DateTimeFormat('en-CA', { timeZone: ZEITZONE, year: 'numeric', month: '2-digit' }).formatToParts(datum);
  return `${teile.find((t) => t.type === 'year').value}-${teile.find((t) => t.type === 'month').value}`;
}

export function monatPlus(ym, n) {
  const [j, m] = String(ym).split('-').map(Number);
  const d = new Date(Date.UTC(j, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function verlaufListe(plan) {
  try {
    const v = JSON.parse(plan?.uebertrag_verlauf || '[]');
    return Array.isArray(v) ? v.filter(Boolean) : [];
  } catch (_e) {
    return [];
  }
}

// Entwurf = in sevDesk noch nicht versendet — gleiche Regel wie src/lib/billing/rechnungsStatus.js
const istEntwurf = (inv) => inv.payment_status === 'draft'
  || (inv.is_sent === false && inv.payment_status !== 'paid' && inv.payment_status !== 'partially_paid');

// Auftragssumme und Verrechnetes je Projekt-Cockpit — dieselbe Zuordnung wie
// calculateProjectFinancials (src/lib/projectFinancials.js), damit Cockpit und Übertrag gleich rechnen.
export function projektFinanzen(projektId, projekt, { auftraege, bloecke, rechnungen }) {
  const eigeneAuftraege = auftraege.filter((o) => o.project_id === projektId);
  const auftragIds = new Set(eigeneAuftraege.map((o) => o.id));
  const eigeneBloecke = bloecke.filter((b) => b.project_id === projektId || (b.confirmed_order_id && auftragIds.has(b.confirmed_order_id)));
  const blockIds = new Set(eigeneBloecke.map((b) => b.id));
  const auftragNummern = new Set(eigeneAuftraege.map((o) => (o.order_number || '').toLowerCase()).filter(Boolean));

  const verknuepft = rechnungen.filter((i) => {
    if (i.payment_status === 'cancelled') return false;
    if (i.project_id === projektId) return true;
    if (i.confirmed_order_id && auftragIds.has(i.confirmed_order_id)) return true;
    if (i.billing_block_id && blockIds.has(i.billing_block_id)) return true;
    if (i.order_number && auftragNummern.has(String(i.order_number).toLowerCase())) return true;
    return false;
  });
  const gezaehlt = verknuepft.filter((i) => !istEntwurf(i));

  const summeAuftraege = eigeneAuftraege.reduce((s, o) => s + num(o.total_net_amount), 0);
  const summeBloecke = eigeneBloecke.reduce((s, b) => s + num(b.amount_net), 0);
  const auftrag = summeAuftraege > 0 ? summeAuftraege : summeBloecke > 0 ? summeBloecke : num(projekt?.total_net_amount);
  // Gutschriften sind mit negativem Betrag gespeichert und kürzen die Summe von selbst
  const verrechnet = gezaehlt.reduce((s, i) => s + num(i.net_amount), 0);

  return {
    auftrag: rund(auftrag),
    verrechnet: rund(verrechnet),
    offen: rund(auftrag - verrechnet),
    auftraege: eigeneAuftraege,
    rechnungen: gezaehlt.filter((i) => !i.is_credit_note),
  };
}

export async function ladeDaten(db) {
  const [plaene, anweisungen, rechnungen, auftraege, bloecke, projekte] = await Promise.all([
    alleSeiten((l, s) => db.MonthlyBillingPlan.list('id', l, s)),
    alleSeiten((l, s) => db.BillingInstruction.list('id', l, s)),
    alleSeiten((l, s) => db.InvoiceRecord.list('id', l, s)),
    alleSeiten((l, s) => db.ConfirmedOrder.list('id', l, s)),
    alleSeiten((l, s) => db.ProjectBillingBlock.list('id', l, s)),
    alleSeiten((l, s) => db.LiquidityProject.list('id', l, s)),
  ]);
  return { plaene, anweisungen, rechnungen, auftraege, bloecke, projekte };
}

// Reine Rechnung: was der Lauf tun würde. Schreibt nichts.
export function berechneUebertrag(daten, monat) {
  const { plaene, anweisungen, rechnungen, auftraege, bloecke, projekte } = daten;
  const anwNachId = new Map(anweisungen.map((a) => [a.id, a]));
  const projektNachId = new Map(projekte.map((p) => [p.id, p]));
  const rechnungNachId = new Map(rechnungen.map((r) => [r.id, r]));

  // Belegte Rechnungen: an einer Anweisung (Datensatz oder sevDesk-ID) oder an einer Planung
  const belegtRec = new Map();
  const belegtSev = new Map();
  const merke = (map, key, wer) => {
    if (!key) return;
    const k = String(key);
    if (!map.has(k)) map.set(k, new Set());
    map.get(k).add(wer);
  };
  for (const a of anweisungen) {
    if (a.status === 'cancelled') continue;
    merke(belegtRec, a.linked_invoice_id, `a:${a.id}`);
    merke(belegtSev, a.sevdesk_invoice_id, `a:${a.id}`);
  }
  for (const p of plaene) merke(belegtRec, p.linked_invoice_id, `p:${p.id}`);
  const rechnungFrei = (r, eigene) => {
    const wer = new Set([...(belegtRec.get(String(r.id)) || []), ...(r.sevdesk_id ? (belegtSev.get(String(r.sevdesk_id)) || []) : [])]);
    eigene.forEach((e) => wer.delete(e));
    return wer.size === 0;
  };

  const finanzCache = new Map();
  const fin = (pid) => {
    if (!finanzCache.has(pid)) finanzCache.set(pid, projektFinanzen(pid, projektNachId.get(pid), { auftraege, bloecke, rechnungen }));
    return finanzCache.get(pid);
  };

  // Regeln 3–5: Hinweis, dass schon verrechnet oder erledigt sein könnte
  // Liefert immer auch die passende freie Rechnung, falls es eine gibt — für „Ist verrechnet“ mit einem Klick.
  const zweifel = (projektId, betrag, ursprungMonat, eigene) => {
    if (!projektId) return null;
    const f = fin(projektId);
    const ab = `${monatPlus(ursprungMonat, -1)}-01`;
    const treffer = f.rechnungen
      .filter((r) => Math.abs(num(r.net_amount) - betrag) <= 1 && (r.invoice_date || '') >= ab && rechnungFrei(r, eigene))
      .sort((a, b) => (a.invoice_date || '').localeCompare(b.invoice_date || ''));
    const r = treffer[0] || null;
    const mitRechnung = r ? `; passende Rechnung ${r.invoice_number || '—'} vom ${datumDe(r.invoice_date)}` : '';
    if (f.auftrag > 0 && f.verrechnet >= f.auftrag - 1) {
      return { art: 'voll_verrechnet', text: `Auftrag voll verrechnet (${eur(f.verrechnet)} von ${eur(f.auftrag)} netto)${mitRechnung}`, rechnung_id: r?.id || null };
    }
    if (f.auftraege.length && f.auftraege.every((o) => ['completed', 'cancelled'].includes(o.status))) {
      return { art: 'ab_abgeschlossen', text: `Auftragsbestätigung abgeschlossen, laut Rechnungen noch ${eur(f.offen)} netto offen${mitRechnung}`, rechnung_id: r?.id || null };
    }
    if (r) {
      return { art: 'gleicher_betrag', text: `Rechnung ${r.invoice_number || '—'} vom ${datumDe(r.invoice_date)} über denselben Betrag`, rechnung_id: r.id };
    }
    return null;
  };

  const kopf = (projektId) => {
    const p = projektNachId.get(projektId);
    return { kunde: p?.customer || '', projekt: p?.project_name || '' };
  };

  const nachziehen = [];
  const uebertragen = [];
  const pruefen = [];
  const ruhend = [];
  let leer = 0;

  for (const p of plaene) {
    if (!p.planning_month || !(p.planning_month < monat)) continue;
    const betrag = rund(p.planned_amount_net);
    const instr = p.linked_billing_instruction_id ? anwNachId.get(p.linked_billing_instruction_id) : null;
    const ursprung = p.postponed_from_month || p.planning_month;
    const basis = {
      art: 'planung', id: p.id, project_id: p.project_id, ...kopf(p.project_id),
      monat: p.planning_month, ursprung, betrag, status: p.billing_status,
      typ: p.planned_invoice_type || '', anweisung_id: instr?.id || null, anweisung_status: instr?.status || null,
    };

    // Regel 1 — die Anweisung führt
    if (instr && VERRECHNET.includes(instr.status)) {
      if (p.billing_status !== 'invoiced') nachziehen.push(basis);
      continue;
    }
    if (['invoiced', 'cancelled'].includes(p.billing_status)) continue;
    if (betrag <= 0) { leer++; continue; }

    // Regel 2 — ruht
    if (p.billing_status === 'on_hold') {
      const z = zweifel(p.project_id, betrag, ursprung, [`p:${p.id}`]);
      ruhend.push({ ...basis, hinweis: z?.text || null });
      continue;
    }

    // Regeln 3–5 — Zweifel, solange kein Mensch entschieden hat
    if (!p.pruefen_erledigt_am) {
      const z = zweifel(p.project_id, betrag, ursprung, [`p:${p.id}`, ...(instr ? [`a:${instr.id}`] : [])]);
      if (z) {
        const r = z.rechnung_id ? rechnungNachId.get(z.rechnung_id) : null;
        pruefen.push({ ...basis, grund: z.art, grund_text: z.text, rechnung_id: z.rechnung_id || null, rechnung_nummer: r?.invoice_number || null });
        continue;
      }
    }

    // Regel 6 — Übertrag
    uebertragen.push({ ...basis, verlauf: verlaufListe(p), anzahl: num(p.uebertrag_anzahl) });
  }

  // Offene Anweisungen aus Vormonaten: nie umdatiert, aber sichtbar im laufenden Monat
  const ersterTag = `${monat}-01`;
  const mitziehend = new Set(uebertragen.filter((u) => u.anweisung_status === 'draft').map((u) => u.anweisung_id));
  const anweisungenOffen = [];
  const anweisungenPruefen = [];
  for (const a of anweisungen) {
    if (!OFFENE_ANWEISUNG.includes(a.status)) continue;
    if (!a.planned_invoice_date || a.planned_invoice_date >= ersterTag) continue;
    if (mitziehend.has(a.id)) continue;
    const betrag = rund(a.instruction_amount_net);
    const basis = {
      art: 'anweisung', id: a.id, project_id: a.project_id,
      kunde: a.customer_name || kopf(a.project_id).kunde, projekt: a.project_name || kopf(a.project_id).projekt,
      monat: a.planned_invoice_date.slice(0, 7), datum: a.planned_invoice_date, betrag, status: a.status,
      typ: a.invoice_type || '',
    };
    const z = betrag > 0 ? zweifel(a.project_id, betrag, basis.monat, [`a:${a.id}`]) : null;
    if (z) {
      const r = z.rechnung_id ? rechnungNachId.get(z.rechnung_id) : null;
      anweisungenPruefen.push({ ...basis, grund: z.art, grund_text: z.text, rechnung_id: z.rechnung_id || null, rechnung_nummer: r?.invoice_number || null });
    } else {
      anweisungenOffen.push(basis);
    }
  }

  const summe = (liste) => rund(liste.reduce((s, x) => s + num(x.betrag), 0));
  return {
    monat,
    nachziehen, uebertragen, pruefen, ruhend, leer,
    anweisungen_offen: anweisungenOffen,
    anweisungen_pruefen: anweisungenPruefen,
    summen: {
      nachziehen: summe(nachziehen), uebertragen: summe(uebertragen), pruefen: summe(pruefen),
      ruhend: summe(ruhend), anweisungen_offen: summe(anweisungenOffen), anweisungen_pruefen: summe(anweisungenPruefen),
    },
  };
}

// Patch für den Übertrag einer Planung in den Monat `monat`
export function uebertragPatch(plan, monat, jetzt) {
  const verlauf = verlaufListe(plan);
  if (plan.planning_month && !verlauf.includes(plan.planning_month)) verlauf.push(plan.planning_month);
  const patch = {
    planning_month: monat,
    planning_type: 'current_month',
    postponed_from_month: plan.postponed_from_month || plan.planning_month,
    uebertrag_verlauf: JSON.stringify(verlauf),
    uebertrag_anzahl: num(plan.uebertrag_anzahl) + 1,
    uebertragen_am: jetzt,
  };
  if (plan.billing_status === 'postponed') patch.billing_status = 'planned';
  return patch;
}

async function inStuecken(liste, fn, groesse = 5) {
  for (let i = 0; i < liste.length; i += groesse) await Promise.all(liste.slice(i, i + groesse).map(fn));
}

const vorherFelder = (p) => ({
  planning_month: p.planning_month, planning_type: p.planning_type, billing_status: p.billing_status,
  postponed_from_month: p.postponed_from_month || null, uebertrag_verlauf: p.uebertrag_verlauf || null,
  uebertrag_anzahl: p.uebertrag_anzahl || 0, uebertragen_am: p.uebertragen_am || null,
});

// Schreibt Regel 1 und Regel 6. Jede Änderung kommt ins Änderungsprotokoll (alter und neuer Stand).
export async function uebertragAnwenden(db, daten, ergebnis, { wer, jetzt }) {
  const planNachId = new Map(daten.plaene.map((p) => [p.id, p]));
  const anwNachId = new Map(daten.anweisungen.map((a) => [a.id, a]));
  const protokoll = [];
  const monat = ergebnis.monat;

  await inStuecken(ergebnis.nachziehen, async (x) => {
    const p = planNachId.get(x.id);
    const patch = { billing_status: 'invoiced' };
    await db.MonthlyBillingPlan.update(p.id, patch);
    protokoll.push({ entity: 'MonthlyBillingPlan', id: p.id, aktion: 'verrechnet_nachgezogen', vorher: vorherFelder(p), nachher: patch, text: `${x.kunde} · ${eur(x.betrag)} · ${x.monat}` });
  });

  await inStuecken(ergebnis.uebertragen, async (x) => {
    const p = planNachId.get(x.id);
    const patch = uebertragPatch(p, monat, jetzt);
    await db.MonthlyBillingPlan.update(p.id, patch);
    protokoll.push({ entity: 'MonthlyBillingPlan', id: p.id, aktion: 'uebertragen', vorher: vorherFelder(p), nachher: patch, text: `${x.kunde} · ${eur(x.betrag)} · ${x.monat} → ${monat}` });
    const a = p.linked_billing_instruction_id ? anwNachId.get(p.linked_billing_instruction_id) : null;
    if (a && a.status === 'draft') {
      const aPatch = { planned_invoice_date: `${monat}-01` };
      await db.BillingInstruction.update(a.id, aPatch);
      protokoll.push({ entity: 'BillingInstruction', id: a.id, aktion: 'entwurf_mitgezogen', vorher: { planned_invoice_date: a.planned_invoice_date }, nachher: aPatch, text: `${a.customer_name || ''} · ${eur(a.instruction_amount_net)}` });
    }
  });

  await protokollieren(db, protokoll, wer);
  return protokoll;
}

export async function protokollieren(db, protokoll, wer) {
  await inStuecken(protokoll, (e) => db.AuditLog.create({
    action: 'update',
    entity_type: e.entity,
    entity_id: e.id,
    user_email: wer,
    details: `Monatsübertrag: ${e.aktion} — ${e.text}`.slice(0, 1900),
    old_value: JSON.stringify(e.vorher),
    new_value: JSON.stringify(e.nachher),
  }).catch(() => {}));
}
