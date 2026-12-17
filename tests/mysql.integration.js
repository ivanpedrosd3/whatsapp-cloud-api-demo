import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createPool,MysqlRepository } from '../src/adapters/mysql.js';
import { validateMessage,normalizeWebhook,syntheticCallback } from '../src/domain/messages.js';
import { config } from '../src/config/index.js';
const s=config();
if(!s.db.database.endsWith('_test') || s.mode!=='MOCK')throw Error('Integration requires disposable database ending _test and MOCK mode');
const pool=createPool(s.db),repo=new MysqlRepository(pool);
const payload={recipientAlias:'demo-customer',template:'order_update',language:'en_US',parameters:['DEMO-1042']};
test('MySQL transaction, concurrent idempotency, lease, signed event persistence and reordering',async()=>{
 try{
  const sql=await readFile(new URL('../migrations/001_initial.sql',import.meta.url),'utf8');
  for(const line of sql.split(';').map(x=>x.trim()).filter(Boolean))await pool.query(line);
  // Never clear an existing database. Run against a fresh disposable schema.
  const [existing]=await pool.query('SELECT COUNT(*) AS n FROM messages');
  assert.equal(Number(existing[0].n),0,'Use an empty disposable test database');
  const now=new Date(),key=randomUUID(),input=validateMessage(payload,key);
  const created=await Promise.all(Array.from({length:4},()=>repo.enqueue(input,'MOCK',now)));
  assert.equal(new Set(created.map(x=>x.id)).size,1);
  const id=created[0].id;
  await assert.rejects(repo.enqueue(validateMessage({...payload,parameters:['DEMO-999']},key),'MOCK',now),{status:409});
  const claims=await Promise.all([repo.claim(now,'MOCK'),repo.claim(now,'MOCK')]);
  assert.equal(claims.filter(Boolean).length,1);
  const job=claims.find(Boolean),providerId='mock:'+id;
  assert.equal(await repo.finish({...job,token:randomUUID()},{status:'ACCEPTED',providerId},now),false);
  const stamp=Math.floor(now.valueOf()/1000);
  const read=normalizeWebhook(syntheticCallback(providerId,'READ',stamp),'MOCK','mock-phone');
  const sent=normalizeWebhook(syntheticCallback(providerId,'SENT',stamp-1),'MOCK','mock-phone');
  await repo.ingest([...read,...read,...sent],now);
  assert.equal(await repo.processInbox(now),true); // unmatched before provider ID saved
  assert.equal(await repo.finish(job,{status:'ACCEPTED',providerId},now),true);
  const later=new Date(now.valueOf()+6000);
  while(await repo.processInbox(later)){}
  assert.equal((await repo.get(id,'MOCK')).status,'READ');
  const history=await repo.history(id,'MOCK',100,0);
  assert.equal(history.filter(x=>x.type==='READ').length,1);
  assert.equal(history.filter(x=>x.type==='SENT').length,1);
  const second=await repo.enqueue(validateMessage(payload,randomUUID()),'MOCK',later);
  const expired=await repo.claim(later,'MOCK');
  assert.equal(expired.message.id,second.id);
  await repo.claim(new Date(later.valueOf()+31000),'MOCK');
  assert.equal((await repo.get(second.id,'MOCK')).status,'UNCERTAIN');
 } finally {await pool.end();}
});
