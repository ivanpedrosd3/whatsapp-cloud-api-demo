import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createServer } from 'node:http';
import { createApp } from '../src/http/app.js';
import { sign,syntheticCallback,AppError } from '../src/domain/messages.js';
const secret='test-fixture-not-a-real-secret';
const config={mode:'MOCK',apiKey:secret,verifyToken:secret,webhookSecret:secret,phoneId:'mock-phone'};
const id='00000000-0000-4000-8000-000000000001';
const body={recipientAlias:'demo-customer',template:'order_update',language:'en_US',parameters:['DEMO-1042']};
const entries=new Map();
const events=[];
const repo={ready:async()=>{},enqueue:async({key,hash},mode)=>{
  const old=entries.get(key);if(old&&old.hash!==hash)throw new AppError(409,'IDEMPOTENCY_CONFLICT','Conflict');
  if(!old)entries.set(key,{hash});return {id,mode,status:'QUEUED'};
},get:async(key)=>key===id?{id,mode:'MOCK',status:'QUEUED'}:null,history:async()=>[],ingest:async(e)=>events.push(...e)};
const server=createServer(createApp(repo,config));
before(async()=>{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});});
after(async()=>{if(server.listening)await new Promise(resolve=>server.close(resolve));});
test('HTTP authentication, validation, idempotency, queries',async()=>{
 const auth='Bearer '+secret;
 await request(server).post('/api/v1/messages').send(body).expect(401);
 await request(server).post('/api/v1/messages').set('Authorization',auth).send(body).expect(400);
 for(let n=0;n<2;n++)await request(server).post('/api/v1/messages').set('Authorization',auth).set('Idempotency-Key','test1').send(body).expect(202);
 assert.equal(entries.size,1);
 await request(server).post('/api/v1/messages').set('Authorization',auth).set('Idempotency-Key','test1').send({...body,parameters:['DEMO-1043']}).expect(409);
 await request(server).get('/api/v1/messages/'+id).set('Authorization',auth).expect(200);
 await request(server).get('/api/v1/messages/'+id+'/events?limit=101').set('Authorization',auth).expect(400);
});
test('HTTP webhook challenge and raw signed body',async()=>{
 await request(server).get('/webhooks/whatsapp').query({'hub.mode':'subscribe','hub.verify_token':secret,'hub.challenge':'123'}).expect(200,'123');
 await request(server).get('/webhooks/whatsapp').query({'hub.mode':'subscribe','hub.verify_token':'wrong','hub.challenge':'123'}).expect(403);
 const raw=JSON.stringify(syntheticCallback('mock:fake','READ',1700000000));
 await request(server).post('/webhooks/whatsapp').set('Content-Type','application/json').set('X-Hub-Signature-256',sign(raw,secret)).send(raw).expect(200);
 await request(server).post('/webhooks/whatsapp').set('Content-Type','application/json').send(raw).expect(403);
 assert.equal(events.length,1);
});
