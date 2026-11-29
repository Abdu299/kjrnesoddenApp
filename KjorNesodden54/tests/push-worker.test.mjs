import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../push-worker/src/index.js';
const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const pkcs8=await crypto.subtle.exportKey('pkcs8',pair.privateKey);
const pem=`-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
const env={GOOGLE_PROJECT_ID:'demo',GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'demo',client_email:'test@example.test',private_key:pem})};
function fixture(expoOk=true) {
  let state='pending', version=1, sent=0;
  const name='projects/demo/databases/(default)/documents/users/customer/notifications/notice';
  const doc=()=>({name,updateTime:`2026-01-01T00:00:0${version}.000Z`,fields:{pushState:{stringValue:state},title:{stringValue:'Mottatt'},orderId:{stringValue:'order'}}});
  const fn=async (input,options={})=>{const u=String(input);
    if(u.includes('oauth2.googleapis.com'))return Response.json({access_token:'token'});
    if(u.includes(':runQuery')){const q=JSON.parse(options.body);return Response.json(q.structuredQuery.where.fieldFilter.value.stringValue===state?[{document:doc()}]:[]);}
    if(u.includes('/pushTokens'))return Response.json({documents:[{fields:{token:{stringValue:'ExpoPushToken[test]'}}}]});
    if(u.includes('exp.host')){sent++;return expoOk?Response.json({data:[{status:'ok'}]}):new Response('',{status:503});}
    if(options.method==='PATCH'){const v=JSON.parse(options.body).fields.pushState.stringValue;state=v;version++;return Response.json(doc());}
    throw Error(`Unexpected ${u}`);
  };return {fn,get state(){return state;},get sent(){return sent;}};
}
async function run(f,event={}){const original=globalThis.fetch;globalThis.fetch=f.fn;let task;try{await worker.scheduled(event,env,{waitUntil:p=>{task=p;}});await task;}finally{globalThis.fetch=original;}}
test('pending push is sent and marked sent',async()=>{const f=fixture();await run(f);assert.equal(f.sent,1);assert.equal(f.state,'sent');});
test('failed push returns to pending for retry',async()=>{const f=fixture(false);await run(f);assert.equal(f.state,'pending');});

function broadcastFixture({tokenCount = 4, future = false, outage = false, suppressCustomers = false} = {}) {
  const prefix = 'projects/demo/databases/(default)/documents';
  const name = `${prefix}/customerBroadcasts/campaign`;
  let version = 1;
  let pending = {
    title: {stringValue: 'Åpent i dag'},
    body: {stringValue: 'Vi leverer frem til kl. 21.'},
    status: {stringValue: 'queued'},
    nextRunAt: {timestampValue: future ? '2099-01-01T10:00:00Z' : '2020-01-01T10:00:00Z'},
  };
  const pushes = [];
  let progress;
  const tokens = Array.from({length: tokenCount}, (_, i) => {
    const id = String(i).padStart(3, '0');
    return {name: `${prefix}/users/${id}/pushTokens/device`, fields: {token: {stringValue: `ExpoPushToken[${id}]`}}};
  });
  const doc = () => ({name, fields: {...pending}, updateTime: `v${version}`});
  const fn = async (input, options = {}) => {
    const u = new URL(input);
    if (u.hostname === 'oauth2.googleapis.com') return Response.json({access_token: 'token'});
    if (u.pathname.endsWith(':runQuery')) {
      const q = JSON.parse(options.body).structuredQuery;
      if (q.from[0].collectionId === 'customerBroadcasts') {
        const due = Date.parse(pending.nextRunAt?.timestampValue) <= Date.parse(q.where.fieldFilter.value.timestampValue);
        return Response.json(due ? [{document: doc()}] : []);
      }
      assert.equal(q.from[0].collectionId, 'pushTokens');
      const startAfter = q.startAt?.values[1].referenceValue;
      const start = startAfter ? tokens.findIndex(token => token.name === startAfter) + 1 : 0;
      return Response.json(tokens.slice(start, start + q.limit).map(document => ({document})));
    }
    if (u.pathname.endsWith('/worker/progress')) {
      return progress ? Response.json({fields: {cursor: progress}}) : new Response('', {status: 404});
    }
    if (u.pathname.endsWith(':commit')) {
      const {writes: [job, checkpoint]} = JSON.parse(options.body);
      if (job.currentDocument.updateTime !== doc().updateTime) return new Response('', {status: 409});
      for (const key of job.updateMask.fieldPaths) {
        if (key in job.update.fields) pending[key] = job.update.fields[key];
        else delete pending[key];
      }
      if (checkpoint) progress = checkpoint.update?.fields.cursor;
      version++;
      return Response.json({writeResults: [{updateTime: doc().updateTime}]});
    }
    if (u.pathname.endsWith(':batchGet')) {
      const {documents} = JSON.parse(options.body);
      return Response.json(documents.map(name => name.endsWith('/001') ? {missing: name} : {
        found: {name, fields: {role: {stringValue: suppressCustomers || name.endsWith('/000') ? 'worker' : 'customer'}}},
      }));
    }
    if (u.hostname === 'exp.host') {
      const messages = JSON.parse(options.body);
      pushes.push(messages);
      if (outage) return new Response('', {status: 503});
      return Response.json({data: messages.map(message => ({status: message.to === 'ExpoPushToken[002]' ? 'error' : 'ok'}))});
    }
    throw Error(`Unexpected ${u}`);
  };
  return {fn, pushes, get fields() { return pending; }, makeDue() { pending.nextRunAt.timestampValue = '2020-01-01T10:00:00Z'; }};
}

async function runBroadcast(fixture) {
  await run(fixture, {cron: '*/2 * * * *'});
}

test('broadcast waits until due, delivers the exact preview text to customers only and records tickets', async () => {
  const f = broadcastFixture({future: true});
  await runBroadcast(f);
  assert.equal(f.pushes.length, 0);
  assert.equal(f.fields.status.stringValue, 'queued');

  f.makeDue();
  await runBroadcast(f);
  assert.deepEqual(f.pushes[0].map(x => x.to), ['ExpoPushToken[002]', 'ExpoPushToken[003]']);
  assert.deepEqual(f.pushes[0][0], {
    to: 'ExpoPushToken[002]', title: 'Åpent i dag', body: 'Vi leverer frem til kl. 21.', sound: 'default',
    data: {kind: 'customer-broadcast'},
  });
  assert.equal(f.fields.status.stringValue, 'complete');
  assert.equal(f.fields.accepted.integerValue, '1');
  assert.equal(f.fields.rejected.integerValue, '1');
  assert.equal(f.fields.nextRunAt, undefined);
  await runBroadcast(f);
  assert.equal(f.pushes.length, 1);
});

test('broadcast continues from the last processed token on the next run', async () => {
  const f = broadcastFixture({tokenCount: 102});
  await runBroadcast(f);
  assert.equal(f.fields.status.stringValue, 'sending');
  assert.equal(f.pushes[0].length, 98);
  await runBroadcast(f);
  assert.deepEqual(f.pushes[1].map(x => x.to), ['ExpoPushToken[100]', 'ExpoPushToken[101]']);
  assert.equal(f.fields.status.stringValue, 'complete');
  assert.equal(f.fields.accepted.integerValue, '99');
  assert.equal(f.fields.hasCursor, undefined);
});

test('broadcast closes cleanly when no devices match', async () => {
  const f = broadcastFixture({suppressCustomers: true});
  await runBroadcast(f);
  assert.equal(f.pushes.length, 0);
  assert.equal(f.fields.status.stringValue, 'complete');
  assert.equal(f.fields.accepted.integerValue, '0');
});

test('broadcast retries provider outages with a lease and reports permanent failure', async () => {
  const f = broadcastFixture({outage: true});
  for (let attempt = 1; attempt <= 5; attempt++) {
    await runBroadcast(f);
    assert.equal(f.fields.attempts.integerValue, String(attempt));
    if (attempt < 5) {
      assert.equal(f.fields.status.stringValue, 'sending');
      await runBroadcast(f);
      assert.equal(f.pushes.length, attempt);
      f.makeDue();
    }
  }
  assert.equal(f.fields.status.stringValue, 'failed');
  assert.equal(f.fields.nextRunAt, undefined);
});
