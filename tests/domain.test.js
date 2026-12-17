import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMessage,advance,sign,verifySignature,normalizeWebhook,syntheticCallback } from '../src/domain/messages.js';
import { config } from '../src/config/index.js';
import { MockProvider,MetaTestProvider,ProviderError } from '../src/adapters/providers.js';
import { processOutbox } from '../src/application/worker.js';
import { ingestWebhook } from '../src/http/app.js';
const body={recipientAlias:'demo-customer',template:'order_update',language:'en_US',parameters:['DEMO-1042']};
const secret='fixture-secret-only-not-real';
const settings={mode:'MOCK',phoneId:'mock-phone',webhookSecret:secret};
test('strict request and canonical hash',()=>{
  const a=validateMessage(body,'key');const b=validateMessage({parameters:body.parameters,language:body.language,template:body.template,recipientAlias:body.recipientAlias},'key');
  assert.equal(a.hash,b.hash);
  for(const input of [{...body,phone:'123'},{...body,recipientAlias:'unknown'},{...body,parameters:['private text']},{...body,template:'other'}])assert.throws(()=>validateMessage(input,'key'),{status:400});
  assert.throws(()=>validateMessage(body,''),{status:400});
});
test('status monotonicity, missing transitions and failure',()=>{
  assert.equal(advance('ACCEPTED','DELIVERED'),'DELIVERED');assert.equal(advance('READ','SENT'),'READ');
  assert.equal(advance('DELIVERED','FAILED'),'DELIVERED');assert.equal(advance('SENT','FAILED'),'FAILED');
  assert.equal(advance('FAILED','READ'),'FAILED');assert.equal(advance('UNCERTAIN','DELIVERED'),'DELIVERED');
});
test('raw signature exact bytes and malformed header',()=>{
  const raw=Buffer.from('{"x":1}'),sig=sign(raw,secret);
  assert.equal(verifySignature(raw,sig,secret),true);
  for(const value of [undefined,'sha256=abc','sha256='+'0'.repeat(64)])assert.equal(verifySignature(raw,value,secret),false);
  assert.equal(verifySignature(Buffer.from('{"x": 1}'),sig,secret),false);
});
test('event normalization is stable; ignores wrong phone/mode and unknown events',()=>{
  const payload=syntheticCallback('mock:123','READ',1700000000);
  const a=normalizeWebhook(payload,'MOCK','mock-phone');assert.equal(a.length,1);
  assert.deepEqual(a,normalizeWebhook(payload,'MOCK','mock-phone'));
  assert.deepEqual(normalizeWebhook(payload,'META_TEST','mock-phone'),[]);
  assert.deepEqual(normalizeWebhook(payload,'MOCK','other'),[]);
  assert.deepEqual(normalizeWebhook(syntheticCallback('mock:123','BOGUS',1700000000),'MOCK','mock-phone'),[]);
  assert.throws(()=>normalizeWebhook({},'MOCK','mock-phone'),{status:400});
});
test('signed webhook verifies before persistence; database errors propagated',async()=>{
  const raw=Buffer.from(JSON.stringify(syntheticCallback('mock:123','SENT',1700000000)));
  let count=0;const repo={ingest:async e=>{count+=e.length;}};
  await ingestWebhook(repo,settings,raw,sign(raw,secret));assert.equal(count,1);
  await assert.rejects(ingestWebhook(repo,settings,raw,'bad'),{status:403});assert.equal(count,1);
  await assert.rejects(ingestWebhook({ingest:async()=>{throw Error('db unavailable');}},settings,raw,sign(raw,secret)),/db unavailable/);
});
test('default config rejects production and meta without opt-in',()=>{
  const env={DEMO_API_KEY:secret,WEBHOOK_VERIFY_TOKEN:secret,MOCK_WEBHOOK_SECRET:secret,DB_PASSWORD:secret};
  assert.equal(config(env).mode,'MOCK');
  assert.throws(()=>config({...env,PROVIDER_MODE:'REAL'}));
  assert.throws(()=>config({...env,PROVIDER_MODE:'META_TEST',META_APP_SECRET:secret}));
  assert.throws(()=>config({}));
});
test('mock provider has deterministic ID',async()=>{
  const p=new MockProvider();assert.deepEqual(await p.send({id:'fake'}),{providerId:'mock:fake'});
});
const meta={mode:'META_TEST',phoneId:'123456789',graphVersion:'v99.0',token:secret,recipient:'00000000000',template:'test_template',language:'en_US'};
test('Meta contract uses fixed host and configured recipient; no network',async()=>{
  let called=0;
  const p=new MetaTestProvider(meta,async(url,options)=>{
    called++;assert.equal(url,'https://graph.facebook.com/v99.0/123456789/messages');
    assert.equal(options.redirect,'error');const data=JSON.parse(options.body);
    assert.equal(data.to,meta.recipient);assert.equal(data.template.name,'test_template');
    assert.equal(data.template.components[0].parameters[0].text,'DEMO-1042');
    return new Response(JSON.stringify({messages:[{id:'wamid.ABC='}]}));
  });
  assert.deepEqual(await p.send(body),{providerId:'wamid.ABC='});
  await assert.rejects(p.send({...body,recipientAlias:'other'}),{kind:'permanent'});assert.equal(called,1);
});
test('Meta timeout and malformed response are ambiguous; explicit rejection differs',async()=>{
  for(const [fn,kind] of [[async()=>{throw Error('network');},'uncertain'],[async()=>new Response('',{status:503}),'uncertain'],[async()=>new Response('{}'),'uncertain'],[async()=>new Response('',{status:429}),'retry'],[async()=>new Response('',{status:400}),'permanent']]){
    await assert.rejects(new MetaTestProvider(meta,fn).send(body),{kind});
  }
});
const now=()=>new Date('2026-12-17T12:00:00Z');
function fakeRepo(attempt=1){const results=[];return {results,claim:async(_now,mode)=>{assert.equal(mode,'MOCK');return {id:'job',token:'claim',attempt,message:{...body,id:'fake'}};},finish:async(j,r)=>{results.push(r);return true;}};}
test('outbox success emits three authenticated synthetic callbacks before finish',async()=>{
  const repo=fakeRepo();const events=[];
  await processOutbox(repo,new MockProvider(),settings,{now,dispatch:async(raw,sig)=>{assert.equal(verifySignature(raw,sig,secret),true);events.push(...normalizeWebhook(JSON.parse(raw),'MOCK','mock-phone'));}});
  assert.deepEqual(events.map(e=>e.status),['SENT','DELIVERED','READ']);assert.equal(repo.results[0].status,'ACCEPTED');
});
test('worker bounded retry and ambiguous failure never blindly retries',async()=>{
  for(const [attempt,kind,status] of [[1,'retry','QUEUED'],[4,'retry','FAILED'],[1,'uncertain','UNCERTAIN'],[1,'permanent','FAILED']]){
    const repo=fakeRepo(attempt);await processOutbox(repo,{send:async()=>{throw new ProviderError(kind,'RATE_LIMIT');}},settings,{now,random:()=>0});assert.equal(repo.results[0].status,status);
  }
});
