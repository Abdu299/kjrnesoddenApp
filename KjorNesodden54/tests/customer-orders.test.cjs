const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');
function setup() {
  const writes = []; let committed = 0, nextId = 0;
  const firestore = {
    collection: (_db, name) => ({ collection: name }),
    doc: (ref, id, explicitId) => typeof ref === 'string' ? {} :
      ref.collection ? { collection: ref.collection, id: id ?? `id${++nextId}` } : { collection: id, id: explicitId },
    getDoc: async () => ({ exists: () => true, data: () => ({ role: 'customer' }) }),
    writeBatch: () => ({ set: (ref, value) => writes.push({ ref, value }), commit: async () => { committed++; } }),
    serverTimestamp: () => 'server-time',
  };
  const service = load('../src/services/restaurantRequestService.ts', {
    'firebase/firestore': firestore,
    './firebase': { auth: { currentUser: { uid: 'user1' } }, db: {} },
  });
  return { ...service, writes, committed: () => committed };
}
const item = (id) => ({ type: 'restaurant', restaurantId: id, restaurantName: id, productId: id, productName: 'Mat', price: 50, quantity: 1 });
const custom = { ...item('butikk'), type: 'custom', customRequest: 'Brød' };
const quote = { fee: 150, customerAreaId: 'tangen', revision: 1, routes: [{ restaurantId: 'r1', fee: 150, restaurantAreaId: 'fjellstrand' }] };
test('mixed order and restaurant requests share one atomic batch, order ID and customer note', async () => {
  const app = setup();
  const result = await app.createRestaurantRequests([item('r1')], 'Kunde', '123', quote, { address: 'Gate 1', coordinates: { latitude: 59.8, longitude: 10.6 }, items: [item('r1'), custom], totalPrice: 50, customerNote: '  Ring når du er fremme  ' });
  assert.equal(app.committed(), 1); assert.equal(app.writes.length, 2);
  const group = app.writes.find(w => w.ref.collection === 'orderGroups');
  const request = app.writes.find(w => w.ref.collection === 'restaurantRequests');
  assert.equal(group.ref.id, result.orderGroupId); assert.equal(request.value.orderGroupId, result.orderGroupId);
  assert.equal(group.value.items.length, 2); assert.equal(group.value.items[1].customRequest, 'Brød');
  assert.equal(group.value.coordinates.latitude, 59.8);
  assert.equal(group.value.customerNote, 'Ring når du er fremme');
  assert.equal(request.value.customerNote, group.value.customerNote);
});
test('custom-only checkout creates an order without a restaurant request', async () => {
  const app = setup();
  await app.createRestaurantRequests([], 'Kunde', '123', { ...quote, fee: null, routes: [] }, { address: 'Gate 1', coordinates: null, items: [custom], totalPrice: 0 });
  assert.equal(app.committed(), 1); assert.equal(app.writes.length, 1);
  assert.equal(app.writes[0].ref.collection, 'orderGroups');
  assert.equal(Object.hasOwn(app.writes[0].value, 'customerNote'), false);
});

test('an admin status button cannot overwrite a newer status from another device', async () => {
  const writes = [];
  const tx = {
    get: async () => ({ exists: () => true, data: () => ({ status: 'on_the_way', customerId: 'customer' }) }),
    update: (...args) => writes.push(args),
    set: (...args) => writes.push(args),
  };
  const { updateOrderStage } = load('../src/services/customerOrders.ts', {
    'firebase/firestore': { doc: () => ({}), runTransaction: (_db, callback) => callback(tx) },
    './firebase': { db: {} },
  });
  await assert.rejects(updateOrderStage('order', 'picked_up', 'ready'), /Statusen er endret/);
  assert.equal(writes.length, 0);
});


test('admin status changes save the matching notice once for each new status', async () => {
  let status = 'confirmed';
  const notices = [];
  const fs = {
    doc: (_ref, ...path) => ({ path }), collection: (_db, ...path) => ({ path }), serverTimestamp: () => 'server-time',
    runTransaction: async (_db, run) => run({
      get: async () => ({ exists: () => true, data: () => ({ status, customerId: 'customer' }) }),
      update: (_doc, changes) => { status = changes.status; },
      set: (_doc, notice) => notices.push(notice),
    }),
  };
  const { updateOrderStage } = load('../src/services/customerOrders.ts', { 'firebase/firestore': fs, './firebase': { db: {} } });
  await updateOrderStage('order', 'preparing');
  await updateOrderStage('order', 'ready');
  await updateOrderStage('order', 'ready');
  assert.deepEqual(notices.map(n => n.event), ['preparing', 'ready']);
  assert.equal(notices[1].title, 'Bestillingen er klar for henting');
  assert.equal(notices[1].pushState, 'pending');
});
