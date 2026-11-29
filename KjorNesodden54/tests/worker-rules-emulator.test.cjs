const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocs, query, where, runTransaction, updateDoc, serverTimestamp } = require('firebase/firestore');
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-kjor', firestore: { rules: readFileSync('firestore(4).rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async ctx => {
    const { setDoc } = require('firebase/firestore'); const db = ctx.firestore();
    await Promise.all([
      setDoc(doc(db, 'users/a'), {role:'worker', active:true}), setDoc(doc(db, 'users/b'), {role:'worker', active:true}),
      setDoc(doc(db, 'users/inactive'), {role:'worker', active:false}), setDoc(doc(db, 'users/customer'), {role:'customer',name:'Kunde',phone:'123'}), setDoc(doc(db, 'users/admin'), {role:'admin'}),
      setDoc(doc(db, 'orderGroups/legacy'), {customerId:'customer', status:'placed'}),
      setDoc(doc(db, 'orderGroups/release'), {customerId:'customer', status:'ready', assignmentStatus:'assigned', assignedWorkerId:'b'}),
      setDoc(doc(db, 'orderGroups/picked'), {customerId:'customer', status:'picked_up', assignmentStatus:'assigned', assignedWorkerId:'b'}),
      setDoc(doc(db, 'orderGroups/order'), {customerId:'customer', assignmentStatus:'available', assignedWorkerId:null, status:'ready', deliveryFee:100}),
    ]);
  });
});
after(async () => { if (env) await env.cleanup(); });
test('active worker queries and atomic assignment; other and deactivated workers are denied', async () => {
  const dbA = env.authenticatedContext('a').firestore(); const dbB = env.authenticatedContext('b').firestore(); const dbInactive = env.authenticatedContext('inactive').firestore();
  await assertSucceeds(getDocs(query(collection(dbA, 'orderGroups'), where('assignmentStatus', '==', 'available'))));
  await assertFails(getDocs(query(collection(dbInactive, 'orderGroups'), where('assignmentStatus', '==', 'available'))));
  const claim = db => runTransaction(db, async tx => { const ref = doc(db,'orderGroups/order'); const s = await tx.get(ref); if (s.data().assignmentStatus !== 'available') throw Error('taken'); tx.update(ref,{ assignmentStatus:'assigned', assignedWorkerId:db === dbA ? 'a' : 'b', assignedAt:serverTimestamp() }); });
  const results = await Promise.allSettled([claim(dbA), claim(dbB)]);
  if (results.filter(r => r.status === 'fulfilled').length !== 1) throw Error('Expected exactly one successful assignment: ' + JSON.stringify(results));
  const winner = results[0].status === 'fulfilled' ? dbA : dbB, loser = winner === dbA ? dbB : dbA;
  await assertFails(getDoc(doc(loser, 'orderGroups/order')));
  await assertSucceeds(getDocs(query(collection(winner,'orderGroups'), where('assignedWorkerId','==', winner === dbA ? 'a' : 'b'))));
  await assertFails(updateDoc(doc(loser,'orderGroups/order'), {status:'delivered', statusUpdatedAt:serverTimestamp(), assignmentStatus:'completed', completedAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(winner,'orderGroups/order'), {status:'picked_up', statusUpdatedAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(winner,'orderGroups/order'), {status:'on_the_way', statusUpdatedAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(winner,'orderGroups/order'), {status:'delivered', statusUpdatedAt:serverTimestamp(), assignmentStatus:'completed', completedAt:serverTimestamp()}));
});

test('only an admin can enable legacy orders, provision or deactivate workers', async () => {
  const admin = env.authenticatedContext('admin').firestore(), customer = env.authenticatedContext('customer').firestore(), worker = env.authenticatedContext('a').firestore();
  const { setDoc } = require('firebase/firestore');
  await assertFails(updateDoc(doc(customer,'users/customer'), { role:'worker', active:true }));
  await assertFails(setDoc(doc(customer,'users/new-worker'), {role:'worker', name:'New', email:'new@example.com', active:true, createdAt:serverTimestamp()}));
  await assertSucceeds(setDoc(doc(admin,'users/new-worker'), {role:'worker', name:'New', email:'new@example.com', active:true, createdAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(worker,'orderGroups/legacy'), {assignmentStatus:'available', assignedWorkerId:null, madeAvailableAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(admin,'orderGroups/legacy'), {assignmentStatus:'available', assignedWorkerId:null, madeAvailableAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(admin,'users/a'), {active:false}));
  await assertFails(getDocs(query(collection(worker,'orderGroups'), where('assignmentStatus','==','available'))));
});

test('customer can create an available order and cannot assign it to a worker', async () => {
  const db = env.authenticatedContext('customer').firestore(), { setDoc } = require('firebase/firestore');
  const data = { customerId:'customer',customerName:'Kunde',customerPhone:'123',address:'Gate 1',coordinates:null,items:[{productName:'Mat'}],totalPrice:50,deliveryFee:null,status:'placed',createdAt:serverTimestamp(),statusUpdatedAt:serverTimestamp(),assignmentStatus:'available',assignedWorkerId:null };
  await assertFails(setDoc(doc(db,'orderGroups/forged'), { ...data, assignmentStatus:'assigned',assignedWorkerId:'b' }));
  await assertSucceeds(setDoc(doc(db,'orderGroups/new'), data));
  await assertSucceeds(setDoc(doc(db,'orderGroups/new-note'), { ...data, customerNote: 'Ring når du er fremme' }));
  await assertFails(setDoc(doc(db,'orderGroups/long-note'), { ...data, customerNote: 'x'.repeat(501) }));
  await assertFails(setDoc(doc(db,'orderGroups/numeric-note'), { ...data, customerNote: 42 }));
});

test('customer order note is accepted by restaurant request rules and readable by the receiving restaurant', async () => {
  const fs = require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await fs.setDoc(doc(db, 'restaurants/note-restaurant'), { active: true });
    await fs.setDoc(doc(db, 'users/note-restaurant-user'), { role: 'restaurant', restaurantId: 'note-restaurant' });
  });
  const customer = env.authenticatedContext('customer').firestore();
  const request = {
    orderGroupId: 'new-note', customerId: 'customer', customerName: 'Kunde', customerPhone: '123',
    restaurantId: 'note-restaurant', restaurantName: 'Restaurant', items: [{ productName: 'Mat' }],
    subtotal: 50, status: 'pending', createdAt: serverTimestamp(), completedAt: null,
  };
  await assertSucceeds(fs.setDoc(doc(customer, 'restaurantRequests/with-note'), { ...request, customerNote: 'Ring når du er fremme' }));
  await assertFails(fs.setDoc(doc(customer, 'restaurantRequests/oversized-note'), { ...request, customerNote: 'x'.repeat(501) }));
  const restaurant = env.authenticatedContext('note-restaurant-user').firestore();
  const saved = await assertSucceeds(getDoc(doc(restaurant, 'restaurantRequests/with-note')));
  assert.equal(saved.data().customerNote, 'Ring når du er fremme');
});

test('only an admin can release an assignment before pickup', async () => {
  const admin = env.authenticatedContext('admin').firestore(), worker = env.authenticatedContext('b').firestore();
  const changes = { assignmentStatus:'available', assignedWorkerId:null, releasedAt:serverTimestamp() };
  await assertFails(updateDoc(doc(worker,'orderGroups/release'), changes));
  await assertFails(updateDoc(doc(admin,'orderGroups/picked'), changes));
  await assertSucceeds(updateDoc(doc(admin,'orderGroups/release'), changes));
});

test('unknown or unapproved delivery fee blocks pickup even for admins', async () => {
  const { setDoc } = require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db,'users/driver'),{role:'worker',active:true});
    await setDoc(doc(db,'orderGroups/unpriced'),{customerId:'customer',status:'ready',assignmentStatus:'assigned',assignedWorkerId:'driver',deliveryFee:null});
    await setDoc(doc(db,'orderGroups/pendingfee'),{customerId:'customer',status:'ready',assignmentStatus:'assigned',assignedWorkerId:'driver',deliveryFee:100,feeProposal:{status:'pending'}});
  });
  const driver = env.authenticatedContext('driver').firestore(), admin = env.authenticatedContext('admin').firestore(), customer = env.authenticatedContext('customer').firestore();
  await assertFails(updateDoc(doc(driver,'orderGroups/unpriced'), {status:'picked_up',statusUpdatedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(admin,'orderGroups/unpriced'), {status:'picked_up',statusUpdatedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(driver,'orderGroups/pendingfee'), {status:'picked_up',statusUpdatedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(customer,'orderGroups/pendingfee'), {deliveryFee:0,feeProposal:{status:'approved'}}));
});

test('customers can only access their own notification inbox and push tokens', async () => {
  const { setDoc }=require('firebase/firestore');
  const mine=env.authenticatedContext('customer').firestore(), other=env.authenticatedContext('b').firestore();
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users/customer/notifications/n1'),{title:'Bekreftet',orderId:'order',read:false}));
  await assertSucceeds(getDoc(doc(mine,'users/customer/notifications/n1')));
  await assertFails(getDoc(doc(other,'users/customer/notifications/n1')));
  await assertFails(setDoc(doc(mine,'users/customer/notifications/fake'),{title:'fake',read:false}));
  await assertSucceeds(updateDoc(doc(mine,'users/customer/notifications/n1'),{read:true}));
  await assertFails(updateDoc(doc(mine,'users/customer/notifications/n1'),{title:'changed'}));
  await assertSucceeds(setDoc(doc(mine,'users/customer/pushTokens/t1'),{token:'ExpoPushToken[test]',updatedAt:serverTimestamp()}));
  await assertFails(getDoc(doc(other,'users/customer/pushTokens/t1')));
});

test('fee proposal and response require matching order and history writes', async () => {
  const { setDoc }=require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore(); await setDoc(doc(db,'users/wfee'),{role:'worker',active:true}); await setDoc(doc(db,'orderGroups/freefee'),{customerId:'customer',status:'ready',deliveryFee:null,assignedWorkerId:'wfee',assignmentStatus:'assigned'});});
  const worker=env.authenticatedContext('wfee').firestore(), other=env.authenticatedContext('b').firestore(), customer=env.authenticatedContext('customer').firestore();
  const proposal={id:'offer1',previousFee:null,proposedFee:150,reason:'Lang rute',proposedBy:'wfee',status:'pending',proposedAt:serverTimestamp()};
  const create = db => runTransaction(db,async tx=>{tx.update(doc(db,'orderGroups/freefee'),{feeProposal:proposal});tx.set(doc(db,'orderGroups/freefee/feeHistory/offer1'),proposal);tx.set(doc(db,'users/customer/notifications/fee1'),{title:'Du har fått et nytt leveringsprisforslag',orderId:'freefee',createdAt:serverTimestamp(),read:false,pushState:'pending',event:'fee'});});
  await assertFails(create(other));
  await assertFails(updateDoc(doc(worker,'orderGroups/freefee'),{feeProposal:proposal}));
  await assertSucceeds(create(worker));
  await assertFails(updateDoc(doc(customer,'orderGroups/freefee'),{deliveryFee:0}));
  await assertSucceeds(runTransaction(customer,async tx=>{const order=doc(customer,'orderGroups/freefee'), history=doc(customer,'orderGroups/freefee/feeHistory/offer1');const snap=await tx.get(order); const p=snap.data().feeProposal;const answer={...p,status:'approved',respondedAt:serverTimestamp(),respondedBy:'customer'};tx.update(order,{feeProposal:answer,deliveryFee:150});tx.update(history,{status:'approved',respondedAt:serverTimestamp(),respondedBy:'customer'});}));
  const updated=await getDoc(doc(customer,'orderGroups/freefee')); if(updated.data().deliveryFee!==150) throw Error('fee not applied');
});

test('an assigned worker can atomically save an order update and customer inbox item, but cannot forge one', async () => {
  const {setDoc}=require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();await setDoc(doc(db,'users/wpush'),{role:'worker',active:true});await setDoc(doc(db,'orderGroups/push-order'),{customerId:'customer',status:'ready',deliveryFee:100,assignmentStatus:'assigned',assignedWorkerId:'wpush'});});
  const worker=env.authenticatedContext('wpush').firestore();
  const notice={title:'Bestillingen er hentet',orderId:'push-order',createdAt:serverTimestamp(),read:false,pushState:'pending',event:'picked_up'};
  await assertFails(setDoc(doc(worker,'users/customer/notifications/forged'),notice));
  await assertSucceeds(runTransaction(worker,async tx=>{tx.update(doc(worker,'orderGroups/push-order'),{status:'picked_up',statusUpdatedAt:serverTimestamp()});tx.set(doc(worker,'users/customer/notifications/genuine'),notice);}));
});

test('admin cancellation atomically updates the order, restaurant request and customer notification', async () => {
  const { setDoc }=require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();await setDoc(doc(db,'orderGroups/admin-cancel'),{customerId:'customer',customerName:'Kunde',status:'confirmed',deliveryFee:100});await setDoc(doc(db,'users/restaurant-cancel-test'),{role:'restaurant',restaurantId:'r1'});await setDoc(doc(db,'restaurantRequests/admin-cancel-r'),{orderGroupId:'admin-cancel',restaurantId:'r1',customerId:'customer',status:'pending'});});
  const admin=env.authenticatedContext('admin').firestore();
  await assertSucceeds(runTransaction(admin,async tx=>{const order=doc(admin,'orderGroups/admin-cancel'), request=doc(admin,'restaurantRequests/admin-cancel-r');await Promise.all([tx.get(order),tx.get(request)]);tx.update(order,{status:'cancelled',statusUpdatedAt:serverTimestamp(),cancellation:{name:'admin',by:'admin',role:'admin',reason:'Restauranten stenger',at:serverTimestamp()}});tx.update(request,{status:'cancelled',cancelledAt:serverTimestamp()});tx.set(doc(admin,'users/customer/notifications/admin-cancel'),{title:'Bestillingen er kansellert',orderId:'admin-cancel',createdAt:serverTimestamp(),read:false,pushState:'pending',event:'cancelled'});}));
  const customer=env.authenticatedContext('customer').firestore();assert.equal((await getDoc(doc(customer,'orderGroups/admin-cancel'))).data().status,'cancelled');
  const restaurant=env.authenticatedContext('restaurant-cancel-test').firestore();await assertFails(updateDoc(doc(restaurant,'restaurantRequests/admin-cancel-r'),{status:'completed',completedAt:serverTimestamp()}));
});

test('only the assigned driver can cancel with a reason and keep the order in history', async () => {
  const { setDoc } = require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await Promise.all([
      setDoc(doc(db, 'users/driving'), { role: 'worker', active: true, name: 'Test Driver' }),
      setDoc(doc(db, 'orderGroups/worker-cancellation'), { customerId: 'customer', assignmentStatus: 'assigned', assignedWorkerId: 'driving', status: 'ready', deliveryFee: 100 }),
      setDoc(doc(db, 'restaurantRequests/worker-cancellation'), { orderGroupId: 'worker-cancellation', status: 'pending', restaurantId: 'r1', customerId: 'customer' }),
    ]);
  });
  const driver = env.authenticatedContext('driving').firestore();
  const other = env.authenticatedContext('b').firestore();
  const orderRef = db => doc(db, 'orderGroups/worker-cancellation');
  const requests = db => query(collection(db, 'restaurantRequests'), where('orderGroupId', '==', 'worker-cancellation'));
  await assertFails(getDocs(requests(other)));
  const matching = await assertSucceeds(getDocs(requests(driver)));
  assert.equal(matching.size, 1);

  const cancellation = reason => ({
    status: 'cancelled', statusUpdatedAt: serverTimestamp(),
    cancellation: { reason, by: 'driving', name: 'Test Driver', role: 'worker', at: serverTimestamp() },
  });
  await assertFails(updateDoc(orderRef(driver), cancellation('  ')));
  await assertFails(updateDoc(orderRef(driver), { ...cancellation('Bilen stoppet'), cancellation: { ...cancellation('Bilen stoppet').cancellation, name: 'Et annet navn' } }));
  await assertFails(updateDoc(matching.docs[0].ref, { status: 'cancelled', cancelledAt: serverTimestamp() }));
  await assertSucceeds(runTransaction(driver, async tx => {
    await Promise.all([tx.get(orderRef(driver)), tx.get(matching.docs[0].ref)]);
    tx.update(orderRef(driver), cancellation('Bilen stoppet'));
    tx.update(matching.docs[0].ref, { status: 'cancelled', cancelledAt: serverTimestamp() });
    tx.set(doc(driver, 'users/customer/notifications/worker-cancellation'), {
      orderId: 'worker-cancellation', title: 'Bestillingen er kansellert', event: 'cancelled',
      createdAt: serverTimestamp(), read: false, pushState: 'pending',
    });
  }));
  const closed = (await getDoc(orderRef(driver))).data();
  assert.equal(closed.assignedWorkerId, 'driving');
  assert.equal(closed.cancellation.reason, 'Bilen stoppet');
});

test('assigned driver can finish a received order without intermediate statuses', async () => {
  const { setDoc } = require('firebase/firestore');
  await env.withSecurityRulesDisabled(async ctx => setDoc(doc(ctx.firestore(), 'orderGroups/direct-finish'), {
    customerId: 'customer', assignedWorkerId: 'b', assignmentStatus: 'assigned', status: 'placed', deliveryFee: 100,
  }));
  const driver = env.authenticatedContext('b').firestore();
  await assertSucceeds(runTransaction(driver, async tx => {
    const ref = doc(driver, 'orderGroups/direct-finish');
    await tx.get(ref);
    tx.update(ref, {
      status: 'delivered', assignmentStatus: 'completed', statusUpdatedAt: serverTimestamp(), completedAt: serverTimestamp(),
    });
    tx.set(doc(driver, 'users/customer/notifications/direct-finish'), {
      orderId: 'direct-finish', title: 'Bestillingen er levert', event: 'delivered',
      createdAt: serverTimestamp(), read: false, pushState: 'pending',
    });
  }));
});

test('admin deletes a closed order and matching app records without deleting unrelated data', async () => {
  const fs = require('firebase/firestore');
  const load = require('./load-typescript.cjs');
  const order = 'history-delete';
  const customerId = 'history-delete-customer';
  const fee = `orderGroups/${order}/feeHistory/fee1`;
  const notice = `users/${customerId}/notifications/matching`;
  const unrelated = `users/${customerId}/notifications/unrelated`;
  const request = 'restaurantRequests/history-delete-request';
  const restaurantAccount = 'history-delete-restaurant';
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      fs.setDoc(fs.doc(db, `orderGroups/${order}`), { status: 'delivered', customerId, deliveryFee: 150 }),
      fs.setDoc(fs.doc(db, 'orderGroups/history-delete-active'), { status: 'placed', customerId }),
      fs.setDoc(fs.doc(db, fee), { proposedFee: 150 }),
      fs.setDoc(fs.doc(db, notice), { orderId: order }),
      fs.setDoc(fs.doc(db, unrelated), { orderId: 'another-order' }),
      fs.setDoc(fs.doc(db, request), { orderGroupId: order, status: 'completed', restaurantId: 'history-r1' }),
      fs.setDoc(fs.doc(db, `users/${restaurantAccount}`), { role: 'restaurant', restaurantId: 'history-r1' }),
    ]);
  });
  const db = env.authenticatedContext('admin').firestore();
  const worker = env.authenticatedContext('b').firestore();
  const service = load('../src/services/adminOrderDeletion.ts', {
    'firebase/firestore': fs,
    './firebase': { auth: { currentUser: { uid: 'admin' } }, db },
  });

  await assertFails(fs.deleteDoc(fs.doc(worker, `orderGroups/${order}`)));
  await assertFails(fs.deleteDoc(fs.doc(db, 'orderGroups/history-delete-active')));
  await assertFails(fs.deleteDoc(fs.doc(db, fee)));
  await assertFails(fs.deleteDoc(fs.doc(db, notice)));
  await assert.rejects(service.deleteHistoryOrder('history-delete-active'), /Bare leverte og kansellerte/);
  await assertSucceeds(service.deleteHistoryOrder(order));
  await assertSucceeds(service.deleteHistoryOrder(order));

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const path of [`orderGroups/${order}`, fee, notice, request]) {
      assert.equal((await fs.getDoc(fs.doc(db, path))).exists(), false, path);
    }
    for (const path of [unrelated, 'orderGroups/history-delete-active', `users/${restaurantAccount}`]) {
      assert.equal((await fs.getDoc(fs.doc(db, path))).exists(), true, path);
    }
  });
});

test('assigned worker can update all forward statuses and confirm with a customer notice', async () => {
  const fs = require('firebase/firestore');
  await env.withSecurityRulesDisabled(ctx => fs.setDoc(doc(ctx.firestore(), 'orderGroups/worker-progress'), {
    customerId: 'customer', assignedWorkerId: 'b', assignmentStatus: 'assigned', status: 'placed', deliveryFee: 100,
  }));
  const driver = env.authenticatedContext('b').firestore();
  const other = env.authenticatedContext('inactive').firestore();
  const change = status => ({ status, statusUpdatedAt: serverTimestamp() });
  const ref = doc(driver, 'orderGroups/worker-progress');
  await assertFails(updateDoc(doc(other, 'orderGroups/worker-progress'), change('confirmed')));
  await assertSucceeds(runTransaction(driver, async tx => {
    await tx.get(ref);
    tx.update(ref, change('confirmed'));
    tx.set(doc(driver, 'users/customer/notifications/worker-confirmed'), {
      orderId: 'worker-progress', title: 'Bestillingen er bekreftet', event: 'confirmed',
      createdAt: serverTimestamp(), read: false, pushState: 'pending',
    });
  }));
  for (const [stage, title] of [
    ['preparing', 'Bestillingen tilberedes'], ['ready', 'Bestillingen er klar for henting'],
  ]) {
    const noticePath = `users/customer/notifications/worker-${stage}`;
    await assertFails(fs.setDoc(doc(driver, noticePath), {
      orderId: 'worker-progress', title, event: stage, createdAt: serverTimestamp(), read: false, pushState: 'pending',
    }));
    await assertSucceeds(runTransaction(driver, async tx => {
      await tx.get(ref);
      tx.update(ref, change(stage));
      tx.set(doc(driver, noticePath), {
        orderId: 'worker-progress', title, event: stage, createdAt: serverTimestamp(), read: false, pushState: 'pending',
      });
    }));
    const customer = env.authenticatedContext('customer').firestore();
    assert.equal((await getDoc(doc(customer, noticePath))).data().title, title);
  }
  await assertSucceeds(updateDoc(ref, change('picked_up')));
  await assertSucceeds(updateDoc(ref, change('on_the_way')));
  await assertFails(updateDoc(ref, change('ready')));
  const customer = env.authenticatedContext('customer').firestore();
  assert.equal((await getDoc(doc(customer, 'orderGroups/worker-progress'))).data().status, 'on_the_way');
});


test('only admins can save validated directional rates and clear them explicitly', async () => {
  const { setDoc } = require('firebase/firestore');
  const admin = doc(env.authenticatedContext('admin').firestore(), 'settings/deliveryPricing');
  const customer = doc(env.authenticatedContext('customer').firestore(), 'settings/deliveryPricing');
  const pricing = {
    schemaVersion: 1, sameAreaFee: 100, revision: 1,
    areaFees: { tangen: 100, bjornemyr: 100, alvaern: 100, fjellstrand: 150, fagerstrand: 250 },
    updatedAt: serverTimestamp(), updatedBy: 'admin',
  };
  await assertSucceeds(setDoc(admin, pricing));

  const changed = { ...pricing, revision: 2,
    routeFees: { fagerstrand: { fjellstrand: 160 }, fjellstrand: { fagerstrand: 150 }, tangen: { fagerstrand: 0 } } };
  await assertFails(setDoc(customer, { ...changed, updatedBy: 'customer' }));
  await assertFails(setDoc(admin, { ...changed, routeFees: { tangen: { fagerstrand: -1 } } }));
  await assertFails(setDoc(admin, { ...changed, routeFees: { tangen: { tangen: 100 } } }));
  await assertFails(setDoc(admin, { ...changed, routeFees: { tangen: { oslo: 100 } } }));
  await assertFails(setDoc(admin, { ...changed, routeFees: { oslo: { tangen: 100 } } }));
  await assertSucceeds(setDoc(admin, changed));
  assert.equal((await assertSucceeds(getDoc(customer))).data().routeFees.tangen.fagerstrand, 0);
  await assertFails(setDoc(admin, { ...pricing, revision: 3 }));
  await assertSucceeds(setDoc(admin, { ...pricing, revision: 3, routeFees: {} }));
});

test('only admins can queue or read broadcasts and clients cannot write delivery state', async () => {
  const { setDoc } = require('firebase/firestore');
  const admin = env.authenticatedContext('admin').firestore();
  const customer = env.authenticatedContext('customer').firestore();
  const worker = env.authenticatedContext('b').firestore();
  const ref = (db, id = 'now') => doc(db, 'customerBroadcasts', id);
  const data = {
    title: 'Åpningstider', body: 'Vi holder åpent.', status: 'queued', createdBy: 'admin',
    createdAt: serverTimestamp(), scheduledFor: serverTimestamp(), nextRunAt: serverTimestamp(),
  };
  await assertSucceeds(setDoc(ref(admin), data));
  await assertSucceeds(getDoc(ref(admin)));
  await assertFails(getDoc(ref(customer)));
  await assertFails(getDoc(ref(worker)));
  await assertFails(setDoc(ref(customer, 'forged'), { ...data, createdBy: 'customer' }));
  await env.withSecurityRulesDisabled(ctx =>
    setDoc(doc(ctx.firestore(), 'customerBroadcasts/now/worker/progress'), { cursor: 'private' }));
  await assertFails(getDoc(doc(admin, 'customerBroadcasts/now/worker/progress')));
  await assertFails(updateDoc(ref(admin), { status: 'complete' }));
  await assertFails(setDoc(ref(admin, 'extra'), { ...data, accepted: 2 }));
  await assertFails(setDoc(ref(admin, 'oversize'), { ...data, body: 'x'.repeat(401) }));
  await assertFails(setDoc(ref(admin, 'invalid-time'), { ...data, nextRunAt: new Date('2099-01-01') }));
  await assertFails(setDoc(ref(admin, 'past'), {
    ...data, scheduledFor: new Date('2020-01-01'), nextRunAt: new Date('2020-01-01'),
  }));
  const scheduledFor = new Date('2099-01-01');
  await assertSucceeds(setDoc(ref(admin, 'later'), { ...data, scheduledFor, nextRunAt: scheduledFor }));
});

test('admins can confirm an initial fee or a price change, with history and a customer notice', async () => {
  const firestore = require('firebase/firestore');
  const { compileFunction } = require('node:vm');
  const ts = require('typescript');
  const { outputText } = ts.transpileModule(readFileSync('src/services/feeService.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  // Firestore validates plain objects against the current JavaScript realm.
  const loadService = compileFunction(outputText, ['exports', 'require']);
  const admin = env.authenticatedContext('admin').firestore();
  const customer = env.authenticatedContext('customer').firestore();
  const worker = env.authenticatedContext('b').firestore();
  function feeService(db, uid) {
    const service = {};
    const dependencies = {
      'firebase/firestore': firestore, './firebase': { db, auth: { currentUser: { uid } } },
    };
    loadService(service, name => dependencies[name]);
    return service;
  }

  for (const previousFee of [null, 150]) {
    const orderId = previousFee === null ? 'admin-first-fee' : 'admin-change-fee';
    const order = db => doc(db, 'orderGroups', orderId);
    await env.withSecurityRulesDisabled(ctx => firestore.setDoc(order(ctx.firestore()), {
      customerId: 'customer', status: 'ready', deliveryFee: previousFee,
      assignmentStatus: 'assigned', assignedWorkerId: 'b',
    }));
    await assertSucceeds(feeService(worker, 'b').proposeFee(orderId, 200, 'Avtalt leveringspris'));
    const { feeProposal } = (await getDoc(order(admin))).data();
    const response = {
      status: 'approved', respondedAt: serverTimestamp(), respondedBy: 'admin', respondedByRole: 'admin',
    };
    await assertFails(updateDoc(order(admin), { deliveryFee: 201, feeProposal: { ...feeProposal, ...response } }));
    await assertFails(firestore.setDoc(doc(admin, 'users/customer/notifications/forged-admin-fee'), {
      title: 'Leveringsprisen er bekreftet av KjørNesodden', orderId,
      createdAt: serverTimestamp(), read: false, pushState: 'pending', event: 'fee_approved',
    }));
    await assertFails(feeService(worker, 'b').respondFee(orderId, feeProposal.id, true, 'admin'));
    await assertFails(feeService(customer, 'customer').respondFee(orderId, feeProposal.id, true, 'admin'));

    await assertSucceeds(feeService(admin, 'admin').respondFee(orderId, feeProposal.id, true, 'admin'));
    await assertSucceeds(feeService(admin, 'admin').respondFee(orderId, feeProposal.id, true, 'admin'));
    const saved = (await getDoc(order(customer))).data();
    const history = (await getDoc(doc(order(admin), 'feeHistory', feeProposal.id))).data();
    assert.equal(saved.deliveryFee, 200);
    assert.equal(saved.feeProposal.previousFee, previousFee);
    assert.equal(saved.feeProposal.status, 'approved');
    assert.equal(saved.feeProposal.respondedBy, 'admin');
    assert.equal(saved.feeProposal.respondedByRole, 'admin');
    assert.deepEqual(history, saved.feeProposal);
    const notices = await getDocs(query(collection(customer, 'users/customer/notifications'),
      where('orderId', '==', orderId), where('event', '==', 'fee_approved')));
    assert.equal(notices.size, 1);
    await assertSucceeds(updateDoc(order(worker), { status: 'picked_up', statusUpdatedAt: serverTimestamp() }));
  }
});
