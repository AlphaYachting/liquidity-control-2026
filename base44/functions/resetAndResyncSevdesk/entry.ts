import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { sevdeskJahre } from '../../shared/sevdeskJahre.js';

const SEVDESK_BASE = 'https://my.sevdesk.de/api/v1';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function sevdeskGet(path, apiKey) {
  const res = await fetch(`${SEVDESK_BASE}${path}`, {
    headers: { 'Authorization': apiKey, 'Content-Type': 'application/json' }
  });
  if (!res.ok) throw new Error(`sevDesk API error ${res.status}: ${await res.text()}`);
  return res.json();
}

function parseAmount(val) {
  return parseFloat(val || '0') || 0;
}

function mapOrderStatus(order) {
  const s = order.status;
  if (s === '1000') return 'completed';
  if (s === '50') return 'cancelled';
  if (s === '100') return 'draft';
  return 'confirmed';
}

function mapInvoiceStatus(inv) {
  if (inv.status === '1000') return 'paid';
  if (inv.status === '50') return 'cancelled';
  if (inv.status === '100') return 'draft';
  return 'open';
}

// Fetch ALL ABs from sevDesk (client-side year filter)
async function fetchAllOrders(apiKey, years) {
  const allOrders = [];
  let offset = 0;
  const limit = 100;
  while (true) {
    const url = `/Order?orderType=AB&limit=${limit}&offset=${offset}&embed=contact&orderBy=orderDate&orderDirection=desc`;
    const data = await sevdeskGet(url, apiKey);
    const batch = data.objects || [];
    allOrders.push(...batch);
    if (batch.length < limit) break;
    offset += limit;
    await sleep(300);
  }
  // Filter client-side by year
  return allOrders.filter(o => {
    const d = o.orderDate || o.deliveryDate || '';
    return years.some(y => d.startsWith(String(y)));
  });
}

// Fetch ALL invoices linked to a specific sevDesk order ID
async function fetchInvoicesForOrder(apiKey, sevdeskOrderId) {
  const url = `/Invoice?origin[id]=${sevdeskOrderId}&origin[objectName]=Order&embed=contact&limit=100`;
  const data = await sevdeskGet(url, apiKey);
  return data.objects || [];
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Admin only' }, { status: 403 });

    const apiKey = Deno.env.get('SEVDESK_API_KEY');
    if (!apiKey) return Response.json({ error: 'SEVDESK_API_KEY not set' }, { status: 500 });

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const action = body.action || 'status'; // 'status' | 'reset_orders' | 'reset_invoices' | 'import_orders' | 'import_invoices'

    // ── STATUS: count existing records ──────────────────────────────────────
    if (action === 'status') {
      const [orders, invoices] = await Promise.all([
        base44.asServiceRole.entities.ConfirmedOrder.list(),
        base44.asServiceRole.entities.InvoiceRecord.list(),
      ]);
      const ordersByYear = {};
      for (const o of orders) {
        const y = (o.confirmation_date || o.created_date || '').substring(0, 4) || 'unbekannt';
        ordersByYear[y] = (ordersByYear[y] || 0) + 1;
      }
      const invoicesByYear = {};
      for (const i of invoices) {
        const y = (i.invoice_date || i.created_date || '').substring(0, 4) || 'unbekannt';
        invoicesByYear[y] = (invoicesByYear[y] || 0) + 1;
      }
      return Response.json({
        success: true,
        total_orders: orders.length,
        total_invoices: invoices.length,
        orders_by_year: ordersByYear,
        invoices_by_year: invoicesByYear,
      });
    }

    // ── RESET ORDERS: delete all ConfirmedOrders + ConfirmedOrderItems ──────
    // Supports sub-actions: 'reset_orders' (full), 'reset_orders_batch' (one page at a time)
    if (action === 'reset_orders' || action === 'reset_orders_batch') {
      const batchSize = 15; // delete max 15 per call to stay well within timeout

      // Fetch one page of orders
      const orders = await base44.asServiceRole.entities.ConfirmedOrder.list(null, batchSize, 0);

      if (orders.length === 0) {
        // No orders left — now clean up items too
        const items = await base44.asServiceRole.entities.ConfirmedOrderItem.list(null, batchSize, 0);
        let deletedItems = 0;
        for (const item of items) {
          await base44.asServiceRole.entities.ConfirmedOrderItem.delete(item.id);
          deletedItems++;
          await sleep(100);
        }
        return Response.json({
          success: true,
          done: items.length === 0,
          deleted_orders: 0,
          deleted_items: deletedItems,
          remaining: 0,
          message: items.length === 0 ? 'Alle ABs und Positionen gelöscht ✓' : `${deletedItems} Positionen gelöscht, weitere folgen...`
        });
      }

      // Unlink billing blocks for this batch
      const orderIds = new Set(orders.map(o => o.id));
      const blocks = await base44.asServiceRole.entities.ProjectBillingBlock.list(null, 200, 0);
      const linkedBlocks = blocks.filter(b => b.confirmed_order_id && orderIds.has(b.confirmed_order_id));
      for (const b of linkedBlocks) {
        await base44.asServiceRole.entities.ProjectBillingBlock.update(b.id, { confirmed_order_id: null });
        await sleep(100);
      }

      // Delete this batch of orders
      let deletedOrders = 0;
      for (const o of orders) {
        await base44.asServiceRole.entities.ConfirmedOrder.delete(o.id);
        deletedOrders++;
        await sleep(100);
      }

      return Response.json({
        success: true,
        done: false, // caller should keep calling until done=true
        deleted_orders: deletedOrders,
        deleted_items: 0,
        unlinked_blocks: linkedBlocks.length,
        remaining: '?', // unknown without full count
        message: `${deletedOrders} ABs gelöscht, weitere folgen...`
      });
    }

    // ── RESET INVOICES: delete batch of InvoiceRecords ──────────────────────
    if (action === 'reset_invoices' || action === 'reset_invoices_batch') {
      const batchSize = 15;
      const invoices = await base44.asServiceRole.entities.InvoiceRecord.list(null, batchSize, 0);
      let deleted = 0;
      for (const inv of invoices) {
        await base44.asServiceRole.entities.InvoiceRecord.delete(inv.id);
        deleted++;
        await sleep(100);
      }
      return Response.json({
        success: true,
        done: invoices.length === 0,
        deleted_invoices: deleted,
        message: invoices.length === 0 ? 'Alle Rechnungen gelöscht ✓' : `${deleted} Rechnungen gelöscht, weitere folgen...`
      });
    }

    // ── IMPORT ORDERS: fetch ABs from sevDesk ab 2025 (inkl. Positionen) ────
    if (action === 'import_orders') {
      const allOrders = await fetchAllOrders(apiKey, sevdeskJahre());

      console.log(`sevDesk: ${allOrders.length} ABs (ab 2025) gefunden`);

      let created = 0;
      let failed = 0;
      let itemsCreated = 0;
      const errors = [];

      for (const ord of allOrders) {
        try {
          const sevdeskId = String(ord.id);
          const orderNumber = ord.header || `sevDesk-${sevdeskId}`;
          const orderDate = ord.orderDate ? ord.orderDate.substring(0, 10) : null;
          const netAmount = parseAmount(ord.sumNet);
          const grossAmount = parseAmount(ord.sumGross);
          const vatRate = netAmount > 0 ? Math.round(((grossAmount - netAmount) / netAmount) * 100) : 20;
          const contactId = ord.contact?.id ? String(ord.contact.id) : null;

          const newOrder = await base44.asServiceRole.entities.ConfirmedOrder.create({
            order_number: orderNumber,
            customer: ord.contact?.name || '',
            project_name: ord.header || `sevDesk-${sevdeskId}`,
            confirmation_date: orderDate,
            total_net_amount: netAmount,
            total_gross_amount: grossAmount,
            vat_rate: vatRate,
            payment_terms: ord.paymentTerms || '',
            status: mapOrderStatus(ord),
            source_type: 'sevdesk',
            notes: `sevDesk ID: ${sevdeskId} | Typ: AB`,
            sevdesk_order_id: sevdeskId,
            ...(contactId ? { sevdesk_contact_id: contactId } : {}),
          });
          created++;

          // Auftragspositionen direkt mitholen
          try {
            const posData = await sevdeskGet(`/OrderPos?order[id]=${sevdeskId}&order[objectName]=Order&embed=part&limit=100`, apiKey);
            const positions = posData.objects || [];
            let posNum = 1;
            for (const pos of positions) {
              const unitPrice = parseAmount(pos.price);
              const qty = parseFloat(pos.quantity || '1') || 1;
              await base44.asServiceRole.entities.ConfirmedOrderItem.create({
                confirmed_order_id: newOrder.id,
                position: posNum++,
                title: pos.name || pos.part?.name || `Position ${posNum}`,
                description: pos.text || '',
                unit: pos.unity?.name || 'pauschal',
                unit_price: unitPrice,
                quantity: qty,
                total_price: unitPrice * qty,
                is_discount: parseAmount(pos.discount || 0) < 0,
                status: 'not_started',
              });
              itemsCreated++;
            }
            console.log(`AB ${sevdeskId}: ${positions.length} Positionen importiert`);
          } catch (posErr) {
            console.error(`AB ${sevdeskId} Positionen fehlgeschlagen: ${posErr.message}`);
          }

          await sleep(300);
        } catch (e) {
          failed++;
          errors.push(e.message);
        }
      }

      return Response.json({
        success: true,
        total_from_sevdesk: allOrders.length,
        created,
        failed,
        itemsCreated,
        errors: errors.slice(0, 10),
        message: `${created} ABs importiert (ab 2025), ${itemsCreated} Positionen, ${failed} Fehler`
      });
    }

    // ── IMPORT INVOICES: fetch invoices linked to imported orders ────────────
    if (action === 'import_invoices') {
      // Load all freshly imported orders
      const allOrders = await base44.asServiceRole.entities.ConfirmedOrder.list();
      const ordersBySevdeskId = {};
      for (const o of allOrders) {
        if (o.sevdesk_order_id) ordersBySevdeskId[o.sevdesk_order_id] = o;
      }

      let created = 0;
      let failed = 0;
      let skipped = 0;
      const errors = [];

      for (const order of allOrders) {
        if (!order.sevdesk_order_id) { skipped++; continue; }
        try {
          const invoices = await fetchInvoicesForOrder(apiKey, order.sevdesk_order_id);
          for (const inv of invoices) {
            try {
              const invoiceDate = inv.invoiceDate ? inv.invoiceDate.substring(0, 10) : null;
              const netAmount = parseAmount(inv.sumNet);
              const grossAmount = parseAmount(inv.sumGross);
              const vatAmount = parseAmount(inv.sumTax);
              const paymentStatus = mapInvoiceStatus(inv);
              const rawPaid = parseAmount(inv.paidAmount || inv.sumGrossPay || '0');
              const paidAmount = rawPaid > 0 ? rawPaid : (paymentStatus === 'paid' ? grossAmount : 0);

              const invoiceType = inv.invoiceType === 'AN' ? 'advance_invoice'
                                : inv.invoiceType === 'SR' ? 'final_invoice'
                                : 'partial_invoice';

              let dueDate = null;
              if (invoiceDate) {
                const days = parseInt(inv.timeToPay || '30', 10) || 30;
                const d = new Date(invoiceDate);
                d.setDate(d.getDate() + days);
                dueDate = d.toISOString().substring(0, 10);
              }

              await base44.asServiceRole.entities.InvoiceRecord.create({
                invoice_number: inv.invoiceNumber || '',
                invoice_date: invoiceDate,
                customer_name: inv.contact?.name || '',
                invoice_type: invoiceType,
                net_amount: netAmount,
                gross_amount: grossAmount,
                vat_amount: vatAmount,
                vat_rate: netAmount > 0 ? Math.round((vatAmount / netAmount) * 100) : 20,
                due_date: dueDate,
                payment_status: paymentStatus,
                paid_amount: paidAmount,
                open_amount: Math.max(0, grossAmount - paidAmount),
                payment_date: paymentStatus === 'paid' && inv.payDate ? inv.payDate.substring(0, 10) : null,
                source_type: 'sevdesk',
                sevdesk_id: String(inv.id),
                confirmed_order_id: order.id,
                match_status: 'auto_matched',
                match_confidence: 100,
                notes: inv.header || '',
                source_file: JSON.stringify(inv),
              });
              created++;
              await sleep(200);
            } catch (e) {
              failed++;
              errors.push(`Invoice ${inv.invoiceNumber}: ${e.message}`);
            }
          }
          await sleep(300);
        } catch (e) {
          failed++;
          errors.push(`Order ${order.sevdesk_order_id}: ${e.message}`);
        }
      }

      return Response.json({
        success: true,
        orders_processed: allOrders.length,
        created,
        failed,
        skipped,
        errors: errors.slice(0, 20),
        message: `${created} Rechnungen importiert, ${failed} Fehler`
      });
    }

    return Response.json({ error: `Unbekannte Aktion: ${action}` }, { status: 400 });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});