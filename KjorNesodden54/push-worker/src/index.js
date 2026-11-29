// Runs on Cloudflare's free Workers plan. No public HTTP endpoint is exposed.
const b64 = value => btoa(String.fromCharCode(...new Uint8Array(value))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const encoded = text => b64(new TextEncoder().encode(text));
async function accessToken(env) {
  const account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  if (account.project_id !== env.GOOGLE_PROJECT_ID) throw Error('Service account project mismatch');
  const now = Math.floor(Date.now()/1000);
  const payload = `${encoded(JSON.stringify({alg:'RS256',typ:'JWT'}))}.${encoded(JSON.stringify({iss:account.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3300}))}`;
  const raw = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----/g,'').replace(/\s/g,'')), c=>c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8',raw,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(payload));
  const response = await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${payload}.${b64(signature)}`})});
  if (!response.ok) throw Error(`Google authentication failed (${response.status})`);
  return (await response.json()).access_token;
}
const url = env => `https://firestore.googleapis.com/v1/projects/${env.GOOGLE_PROJECT_ID}/databases/(default)/documents`;
async function call(url, token, options={}) {
  const res=await fetch(url,{...options,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...(options.headers||{})}});
  if(!res.ok) throw Error(`Firestore request failed (${res.status})`);
  return res.json();
}
async function queryState(env,token,state) {
  const rows=await call(`${url(env)}:runQuery`,token,{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'notifications',allDescendants:true}],where:{fieldFilter:{field:{fieldPath:'pushState'},op:'EQUAL',value:{stringValue:state}}},limit:100}})});
  return rows.filter(row=>row.document).map(row=>row.document);
}
async function setState(env,token,document,state) {
  const relative=document.name.split('/documents/')[1];
  const params=new URLSearchParams({'updateMask.fieldPaths':'pushState','currentDocument.updateTime':document.updateTime});
  return call(`${url(env)}/${relative}?${params}`,token,{method:'PATCH',body:JSON.stringify({fields:{pushState:{stringValue:state}}})});
}
async function deliver(env,token,document) {
  // Compare-and-set prevents concurrent cron runs from claiming the same notice.
  let claimed; try { claimed=await setState(env,token,document,'sending'); } catch { return; }
  const relative=claimed.name.split('/documents/')[1]; const parts=relative.split('/');
  if(parts.length!==4 || parts[0]!=='users' || parts[2]!=='notifications') throw Error('Invalid notification path');
  try {
    const page=await call(`${url(env)}/users/${parts[1]}/pushTokens?pageSize=100`,token);
    const data=claimed.fields; const messages=(page.documents||[]).map(d=>d.fields?.token?.stringValue).filter(t=>/^(Expo|Exponent)PushToken\[[^\]]+\]$/.test(t||'')).map(to=>({to,title:data.title?.stringValue||'Bestilling',body:'Åpne appen for å se bestillingen.',data:{orderId:data.orderId?.stringValue},sound:'default'}));
    if(messages.length){const response=await fetch('https://exp.host/--/api/v2/push/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(messages)});if(!response.ok)throw Error(`Expo rejected request (${response.status})`);const body=await response.json();if(!Array.isArray(body.data))throw Error('Invalid Expo response');for(const ticket of body.data)if(ticket.status==='error')console.error('Expo ticket error',ticket.details?.error||ticket.message);}
    await setState(env,token,claimed,'sent');
  } catch(error) { console.error('Notification delivery failed',error.message); try {await setState(env,token,claimed,'pending');} catch {} }
}
const BROADCAST_CRON = '*/2 * * * *';
const BROADCAST_BATCH_SIZE = 100;
const BROADCAST_LEASE_MS = 3 * 60_000;
const MAX_BROADCAST_ATTEMPTS = 5;
const expoToken = /^(Expo|Exponent)PushToken\[[^\]]+\]$/;
const firestoreString = stringValue => ({stringValue});
const firestoreNumber = integerValue => ({integerValue: String(integerValue)});
const firestoreTime = time => ({timestampValue: new Date(time).toISOString()});

async function runBroadcastQuery(env, token, structuredQuery) {
  const rows = await call(`${url(env)}:runQuery`, token, {
    method: 'POST', body: JSON.stringify({structuredQuery}), signal: AbortSignal.timeout(15_000),
  });
  return rows.flatMap(row => row.document ? [row.document] : []);
}

async function updateBroadcast(env, token, broadcast, fields, {remove = [], cursor} = {}) {
  const writes = [{
    update: {name: broadcast.name, fields},
    updateMask: {fieldPaths: [...Object.keys(fields), ...remove]},
    currentDocument: {updateTime: broadcast.updateTime},
  }];
  if (cursor !== undefined) {
    // Keep the token-based cursor in a backend-only subcollection.
    const progress = `${broadcast.name}/worker/progress`;
    writes.push(cursor ? {update: {name: progress, fields: {cursor}}} : {delete: progress});
  }
  const {writeResults} = await call(`${url(env)}:commit`, token, {
    method: 'POST', signal: AbortSignal.timeout(15_000), body: JSON.stringify({writes}),
  });
  return {
    ...broadcast, fields: {...broadcast.fields, ...fields},
    updateTime: writeResults[0].updateTime,
  };
}

async function broadcastRecipients(env, token, broadcast) {
  let cursor;
  if (broadcast.fields.hasCursor?.booleanValue) {
    const relative = broadcast.name.split('/documents/')[1];
    const progress = await call(`${url(env)}/${relative}/worker/progress`, token, {
      signal: AbortSignal.timeout(15_000),
    });
    cursor = progress.fields.cursor.mapValue.fields;
  }
  const documents = await runBroadcastQuery(env, token, {
    from: [{collectionId: 'pushTokens', allDescendants: true}],
    select: {fields: [{fieldPath: 'token'}]},
    orderBy: [{field: {fieldPath: 'token'}, direction: 'ASCENDING'}, {field: {fieldPath: '__name__'}, direction: 'ASCENDING'}],
    ...(cursor ? {startAt: {values: [cursor.token, cursor.name], before: false}} : {}),
    limit: BROADCAST_BATCH_SIZE + 1,
  });
  const page = documents.slice(0, BROADCAST_BATCH_SIZE);
  const usersWithTokens = page.flatMap(doc => {
    const match = /^(.*\/documents\/users\/[^/]+)\/pushTokens\/[^/]+$/.exec(doc.name);
    const token = doc.fields?.token?.stringValue;
    return match && expoToken.test(token || '') ? [{user: match[1], token}] : [];
  });
  const users = [...new Set(usersWithTokens.map(entry => entry.user))];
  let recipients = [];
  if (users.length) {
    const rows = await call(`${url(env)}:batchGet`, token, {
      method: 'POST', body: JSON.stringify({documents: users, mask: {fieldPaths: ['role']}}),
      signal: AbortSignal.timeout(15_000),
    });
    const customers = new Set(rows.filter(row => row.found?.fields?.role?.stringValue === 'customer')
      .map(row => row.found.name));
    recipients = [...new Set(usersWithTokens.filter(entry => customers.has(entry.user)).map(entry => entry.token))];
  }
  const previousToken = cursor?.attempted?.booleanValue ? cursor.token.stringValue : undefined;
  const last = page.at(-1);
  const nextCursor = documents.length > BROADCAST_BATCH_SIZE && last
    ? {mapValue: {fields: {
        token: last.fields.token,
        name: {referenceValue: last.name},
        attempted: {booleanValue: last.fields.token.stringValue === previousToken ||
          recipients.includes(last.fields.token.stringValue)},
      }}}
    : null;
  return {recipients: recipients.filter(token => token !== previousToken), nextCursor};
}

async function sendBroadcast(tokens, title, body) {
  if (!tokens.length) return {accepted: 0, rejected: 0};
  const messages = tokens.map(to => ({
    to, title, body, sound: 'default', data: {kind: 'customer-broadcast'},
  }));
  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(messages), signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw Error(`Expo rejected broadcast (${response.status})`);
  const {data} = await response.json();
  if (!Array.isArray(data) || data.length !== tokens.length ||
      data.some(ticket => ticket?.status !== 'ok' && ticket?.status !== 'error')) {
    throw Error('Invalid Expo broadcast response');
  }
  const accepted = data.filter(ticket => ticket.status === 'ok').length;
  return {accepted, rejected: data.length - accepted};
}

async function deliverDueBroadcast(env, token) {
  const [broadcast] = await runBroadcastQuery(env, token, {
    from: [{collectionId: 'customerBroadcasts'}],
    where: {fieldFilter: {field: {fieldPath: 'nextRunAt'}, op: 'LESS_THAN_OR_EQUAL', value: firestoreTime(Date.now())}},
    orderBy: [{field: {fieldPath: 'nextRunAt'}, direction: 'ASCENDING'}],
    limit: 1,
  });
  if (!broadcast) return;

  // Moving nextRunAt into the future leases this page to one invocation.
  // The order-by query can recover the same page after a crashed invocation.
  let claimed;
  try {
    claimed = await updateBroadcast(env, token, broadcast, {
      status: firestoreString('sending'), nextRunAt: firestoreTime(Date.now() + BROADCAST_LEASE_MS),
    });
  } catch (error) {
    console.warn('Could not claim broadcast page', error.message);
    return;
  }

  const fields = claimed.fields;
  let page, counts;
  try {
    page = await broadcastRecipients(env, token, claimed);
    counts = await sendBroadcast(page.recipients, fields.title.stringValue, fields.body.stringValue);
  } catch (error) {
    console.error('Broadcast page failed', error.message);
    const attempts = Number(fields.attempts?.integerValue ?? 0) + 1;
    if (attempts >= MAX_BROADCAST_ATTEMPTS) {
      await updateBroadcast(env, token, claimed,
        {status: firestoreString('failed'), attempts: firestoreNumber(attempts)},
        {remove: ['nextRunAt', 'hasCursor'], cursor: null});
    } else {
      await updateBroadcast(env, token, claimed, {attempts: firestoreNumber(attempts)});
    }
    return;
  }

  const totals = {
    accepted: firestoreNumber(Number(fields.accepted?.integerValue ?? 0) + counts.accepted),
    rejected: firestoreNumber(Number(fields.rejected?.integerValue ?? 0) + counts.rejected),
  };
  if (page.nextCursor) {
    await updateBroadcast(env, token, claimed, {
      ...totals, attempts: firestoreNumber(0), hasCursor: {booleanValue: true},
      nextRunAt: firestoreTime(Date.now()),
    }, {cursor: page.nextCursor});
  } else {
    await updateBroadcast(env, token, claimed, {
      ...totals, status: firestoreString('complete'), completedAt: firestoreTime(Date.now()),
    }, {remove: ['nextRunAt', 'hasCursor', 'attempts'], cursor: null});
  }
}

async function processOrderPush(env, token) {
  const stale = await queryState(env, token, 'sending');
  for (const doc of stale) {
    if (Date.now() - Date.parse(doc.updateTime) > 120_000) {
      try { await setState(env, token, doc, 'pending'); } catch {}
    }
  }
  const pending = await queryState(env, token, 'pending');
  for (const doc of pending) await deliver(env, token, doc);
}

export default {
  scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      const token = await accessToken(env);
      await (event.cron === BROADCAST_CRON ? deliverDueBroadcast(env, token) : processOrderPush(env, token));
    })());
  },
};
