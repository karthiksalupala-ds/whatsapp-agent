import assert from 'node:assert/strict';
import { repo } from '../src/db/repository';
import { processInboundMessage } from '../src/lib/agent-engine';
import { generateInvoicePdfBuffer } from '../src/lib/invoice';
import { DEMO_CUSTOMER_PHONE, DEMO_OWNER_PHONE, RICE_MILL_TENANT_ID } from '../src/db/seed-data';

async function main() {
  console.log('1) Resetting demo state...');
  await repo.resetDemoData();
  const tenant = await repo.getTenant(RICE_MILL_TENANT_ID);
  assert(tenant, 'Rice mill tenant should exist');

  console.log('2) Simulating Telugu/Tenglish voice note order...');
  const r1 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: DEMO_CUSTOMER_PHONE,
    fromName: 'Venkatesh Kirana',
    messageType: 'voice',
    voiceTranscript: '6 bags Sona Masoori 25kg kavali, Kukatpally shop ki pampandi.',
    voiceDurationSec: 5,
    sourceChannel: 'simulator',
  });
  assert(r1.replies.length > 0, 'Should reply with quote summary');
  assert(r1.replies[0].content.includes('WHOLESALE'), 'Should apply wholesale pricing for 6 bags');

  console.log('3) Simulating Hyderabad location pin...');
  const r2 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: DEMO_CUSTOMER_PHONE,
    messageType: 'location',
    location: { lat: 17.4948, lng: 78.3996, label: 'KPHB Phase 3' },
    sourceChannel: 'simulator',
  });
  assert(r2.replies[0].content.includes('KPHB Phase 3'), 'Should save dropped pin');

  console.log('4) Confirming order (UPI)...');
  const r3 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: DEMO_CUSTOMER_PHONE,
    messageType: 'interactive',
    buttonId: 'confirm_order_upi',
    text: 'Confirm (UPI)',
    sourceChannel: 'simulator',
  });
  assert(r3.order, 'Should create order awaiting approval');
  assert.equal(r3.order.status, 'awaiting_approval');
  assert.equal(r3.order.deliveryFee, 0, 'Free delivery at 5+ bags');
  assert(r3.ownerAlerts.length === 1, 'Should alert owner on WhatsApp');

  console.log('5) Owner approving order...');
  const stockBefore = (await repo.listProducts(RICE_MILL_TENANT_ID)).find((p) => p.sku === 'SM-OLD-25')!.stockQty;
  const r4 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: DEMO_OWNER_PHONE,
    messageType: 'interactive',
    buttonId: `approve_${r3.order.id}`,
    text: `Approve ${r3.order.orderNumber}`,
    sourceChannel: 'simulator',
  });
  assert.equal(r4.order?.status, 'approved');
  const stockAfter = (await repo.listProducts(RICE_MILL_TENANT_ID)).find((p) => p.sku === 'SM-OLD-25')!.stockQty;
  assert.equal(stockAfter, stockBefore - 6, `Stock should decrement by 6 on approve (${stockBefore} -> ${stockAfter})`);

  console.log('6) Generating real PDF bill + UPI QR...');
  const pdf = await generateInvoicePdfBuffer(r4.order!, tenant);
  assert(pdf.length > 1500, `PDF should be valid and non-empty (got ${pdf.length} bytes)`);
  assert.equal(pdf.subarray(0, 4).toString('ascii'), '%PDF', 'Should have PDF magic header');

  console.log('7) Dispatching order + alerting driver...');
  const r5 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: DEMO_OWNER_PHONE,
    messageType: 'interactive',
    buttonId: `dispatch_${r3.order.id}`,
    text: 'Dispatch + Alert Driver',
    sourceChannel: 'simulator',
  });
  assert.equal(r5.order?.status, 'out_for_delivery');
  assert(r5.driverAlerts.length === 1, 'Should notify driver');

  console.log('8) Owner updating daily rice rate...');
  await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: DEMO_OWNER_PHONE,
    messageType: 'text',
    text: 'Sona Masoori 25kg 1490 chey',
    sourceChannel: 'simulator',
  });
  const products = await repo.listProducts(RICE_MILL_TENANT_ID);
  const sona = products.find((p) => p.sku === 'SM-OLD-25');
  assert.equal(sona?.retailPrice, 1490, 'Owner command should update retail rate');

  console.log('9) Resetting demo state cleanly...');
  await repo.resetDemoData();
  console.log('ALL SMOKE TESTS PASSED!');
}

main().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
