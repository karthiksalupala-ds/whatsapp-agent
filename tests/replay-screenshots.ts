import assert from 'node:assert/strict';
import { repo } from '../src/db/repository';
import { processInboundMessage } from '../src/lib/agent-engine';
import { RICE_MILL_TENANT_ID } from '../src/db/seed-data';

const TEST_PHONE = '+919999988888';

async function main() {
  console.log('Replaying the EXACT conversation from user screenshots...');
  await repo.resetDemoData();

  const r1 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'Hi',
    sourceChannel: 'simulator',
  });
  assert(r1.replies[0].meta?.buttons?.length === 3, 'Hi should return 3 interactive buttons');
  console.log('1) Hi -> buttons:', r1.replies[0].meta!.buttons!.map((b) => b.title));

  const rRates = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    buttonId: 'cmd_catalog',
    text: 'Rice Rates',
    sourceChannel: 'simulator',
  });
  assert(rRates.replies[0].meta?.imageUrl?.includes('catalog-poster'), 'Rice Rates should send visual 6-photo Rate Card Poster');
  assert(rRates.replies[1].meta?.listMenu?.sections[0].rows.length === 6, 'Rice Rates should follow with interactive List Menu with 6 items');
  console.log('2) Rice Rates -> poster + list menu rows:', rRates.replies[1].meta!.listMenu!.sections[0].rows.length);

  const r2 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'Sona masoori 2tkg',
    sourceChannel: 'simulator',
  });
  assert(`${r2.replies[0].meta?.header || ''} ${r2.replies[0].content}`.includes('Sona Masoori (Old)'), 'Should handle typo "2tkg" -> 25kg');
  assert(r2.replies[0].meta?.buttons?.length === 3, 'Should offer 1/2/5 bag buttons');
  console.log('3) "Sona masoori 2tkg" ->', r2.replies[0].meta!.buttons!.map((b) => b.title));

  const r3 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'Nak 2 bags kavali',
    sourceChannel: 'simulator',
  });
  assert(r3.replies[0].content.includes('2,900'), 'Should add 2 bags = ₹2,900');
  assert(r3.replies[0].meta?.requestLocation === true, 'Should send native GPS location request button');
  console.log('4) "Nak 2 bags kavali" -> area prompt OK');

  const rHyd = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'hyd',
    sourceChannel: 'simulator',
  });
  assert(rHyd.replies[0].meta?.requestLocation === true, 'Vague "hyd" should trigger native GPS location request button');
  console.log('4b) Vague "hyd" rejected -> native Send location GPS button OK');

  const r4 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'Uppal, Hyderabad',
    sourceChannel: 'simulator',
  });
  assert(r4.replies[0].content.includes('Uppal, Hyderabad'), 'Should remember area');
  assert(r4.replies[0].meta?.buttons?.some((b) => b.id === 'pay_upi'), 'Should show UPI / Online button');
  assert(r4.replies[0].meta?.buttons?.some((b) => b.id === 'pay_cod'), 'Should show COD button');
  console.log('5) "Uppal, Hyderabad" -> payment buttons:', r4.replies[0].meta!.buttons!.map((b) => b.title));

  const r5 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'Online',
    sourceChannel: 'simulator',
  });
  assert(!r5.replies[0].content.includes('prod_'), 'Must NEVER leak internal product IDs');
  assert(r5.replies[0].meta?.buttons?.some((b) => b.id === 'confirm_order'), 'Should show Confirm Order button');
  console.log('6) "Online" -> Confirm Order button OK (NO amnesia!)');

  const r6 = await processInboundMessage({
    tenantId: RICE_MILL_TENANT_ID,
    fromPhone: TEST_PHONE,
    text: 'Yes',
    sourceChannel: 'simulator',
  });
  assert(r6.order, 'Replying "Yes" MUST submit the order!');
  assert.equal(r6.order.deliveryArea, 'Uppal, Hyderabad');
  assert.equal(r6.order.paymentMethod, 'upi');
  assert.equal(r6.order.totalAmount, 2980);
  console.log(`7) "Yes" -> ORDER CREATED #${r6.order.orderNumber} (₹${r6.order.totalAmount}, ${r6.order.deliveryArea}, UPI)`);

  await repo.resetDemoData();
  console.log('ALL 7 SCREENSHOT REPLAY ASSERTIONS PASSED!');
}

main().catch((err) => {
  console.error('Replay test failed:', err);
  process.exit(1);
});
