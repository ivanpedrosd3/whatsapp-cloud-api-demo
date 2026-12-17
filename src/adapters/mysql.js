import mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import { AppError, advance } from '../domain/messages.js';

export const createPool = options => mysql.createPool(options);
const publicMessage = row => ({ id: row.id, mode: row.mode, status: row.status,
  recipientAlias: row.recipient_alias, template: row.template, language: row.language,
  parameters: typeof row.parameters_json === 'string' ? JSON.parse(row.parameters_json) : row.parameters_json });
export class MysqlRepository {
  constructor(pool) { this.pool = pool; }
  async tx(fn) {
    const c = await this.pool.getConnection();
    try { await c.beginTransaction(); const result = await fn(c); await c.commit(); return result; }
    catch (error) { await c.rollback(); throw error; } finally { c.release(); }
  }
  async ready() { await this.pool.query('SELECT 1 FROM messages LIMIT 1'); }
  async enqueue({ value, hash, key }, mode, now = new Date()) {
    const scope = mode;
    const id = randomUUID();
    try {
      return await this.tx(async c => {
        await c.execute('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [id,mode,value.recipientAlias,value.template,value.language,JSON.stringify(value.parameters),'QUEUED',null,now,now,now]);
        await c.execute('INSERT INTO idempotency_keys VALUES (?,?,?,?)',[scope,key,hash,id]);
        await c.execute('INSERT INTO outbox_jobs (id,message_id,state,next_attempt_at,created_at,updated_at) VALUES (?,?,?,?,?,?)',
          [randomUUID(),id,'PENDING',now,now,now]);
        await this.event(c,id,'QUEUED',null,now,now);
        return {id,mode,status:'QUEUED'};
      });
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [rows] = await this.pool.execute('SELECT k.request_hash,m.id,m.mode,m.status FROM idempotency_keys k JOIN messages m ON m.id=k.message_id WHERE k.scope=? AND k.request_key=?',[scope,key]);
      if (!rows.length) throw error;
      if (rows[0].request_hash !== hash) throw new AppError(409,'IDEMPOTENCY_CONFLICT','Key already used for different request');
      const { id,mode,status } = rows[0]; return {id,mode,status};
    }
  }
  async get(id, mode) {
    const [rows] = await this.pool.execute('SELECT id,mode,status,created_at AS createdAt,updated_at AS updatedAt FROM messages WHERE id=? AND mode=?',[id,mode]);
    return rows[0] || null;
  }
  async history(id, mode, limit, offset) {
    const [rows] = await this.pool.execute('SELECT e.event_type AS type,e.occurred_at AS occurredAt,e.recorded_at AS recordedAt,e.metadata FROM message_events e JOIN messages m ON m.id=e.message_id WHERE e.message_id=? AND m.mode=? ORDER BY e.id LIMIT ? OFFSET ?',[id,mode,limit,offset]);
    return rows;
  }
  async event(c,id,type,key,occurred,now,metadata=null) {
    await c.execute('INSERT INTO message_events (message_id,event_type,event_key,occurred_at,recorded_at,metadata) VALUES (?,?,?,?,?,?)',[id,type,key,occurred,now,metadata && JSON.stringify(metadata)]);
  }
  async claim(now, mode) {
    return this.tx(async c => {
      const [expired] = await c.execute("SELECT o.id,o.message_id FROM outbox_jobs o JOIN messages m ON m.id=o.message_id WHERE o.state='CLAIMED' AND m.mode=? AND o.lease_until<=? ORDER BY o.lease_until LIMIT 10 FOR UPDATE SKIP LOCKED",[mode,now]);
      for (const row of expired) {
        await c.execute("UPDATE outbox_jobs SET state='DONE',claim_token=NULL,lease_until=NULL,sanitized_error_code='LEASE_EXPIRED',updated_at=? WHERE id=?",[now,row.id]);
        await c.execute("UPDATE messages SET status='UNCERTAIN',updated_at=?,last_status_at=? WHERE id=? AND status='SENDING'",[now,now,row.message_id]);
        await this.event(c,row.message_id,'UNCERTAIN',null,now,now,{code:'LEASE_EXPIRED'});
      }
      const [rows] = await c.execute("SELECT o.id,o.message_id,o.attempt_count FROM outbox_jobs o JOIN messages m ON m.id=o.message_id WHERE o.state='PENDING' AND m.mode=? AND o.next_attempt_at<=? ORDER BY o.next_attempt_at,o.id LIMIT 1 FOR UPDATE SKIP LOCKED",[mode,now]);
      if (!rows.length) return null;
      const job = rows[0], token = randomUUID(), attempt = job.attempt_count + 1;
      await c.execute("UPDATE outbox_jobs SET state='CLAIMED',claim_token=?,attempt_count=?,lease_until=?,updated_at=? WHERE id=?",[token,attempt,new Date(now.valueOf()+30000),now,job.id]);
      await c.execute("UPDATE messages SET status='SENDING',updated_at=?,last_status_at=? WHERE id=?",[now,now,job.message_id]);
      const [messages] = await c.execute('SELECT * FROM messages WHERE id=?',[job.message_id]);
      await this.event(c,job.message_id,'SENDING',null,now,now,{attempt});
      return {id:job.id,token,attempt,message:publicMessage(messages[0])};
    });
  }
  async finish(job,result,now) {
    return this.tx(async c => {
      const [rows] = await c.execute("SELECT message_id FROM outbox_jobs WHERE id=? AND state='CLAIMED' AND claim_token=? AND lease_until>? FOR UPDATE",[job.id,job.token,now]);
      if (!rows.length) return false;
      const id = rows[0].message_id;
      await c.execute('UPDATE outbox_jobs SET state=?,next_attempt_at=?,claim_token=NULL,lease_until=NULL,sanitized_error_code=?,updated_at=? WHERE id=?',
        [result.status==='QUEUED'?'PENDING':'DONE',result.nextAttempt || now,result.code || null,now,job.id]);
      await c.execute('UPDATE messages SET status=?,provider_message_id=COALESCE(?,provider_message_id),updated_at=?,last_status_at=? WHERE id=?',
        [result.status,result.providerId || null,now,now,id]);
      await this.event(c,id,result.status,null,now,now,result.code?{code:result.code}:null);
      return true;
    });
  }
  async ingest(events,now = new Date()) {
    return this.tx(async c => {
      for (const e of events) {
        await c.execute('INSERT INTO inbox_events (mode,event_key,provider_message_id,status,occurred_at,next_attempt_at,created_at) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id',
          [e.mode,e.key,e.providerId,e.status,e.occurredAt,now,now]);
      }
    });
  }
  async processInbox(now = new Date()) {
    return this.tx(async c => {
      const [rows] = await c.execute("SELECT * FROM inbox_events WHERE state='PENDING' AND next_attempt_at<=? ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",[now]);
      if (!rows.length) return false;
      const e = rows[0];
      const [messages] = await c.execute('SELECT id,status,last_status_at FROM messages WHERE mode=? AND provider_message_id=? FOR UPDATE',[e.mode,e.provider_message_id]);
      if (!messages.length) {
        const count=e.attempt_count+1;
        await c.execute('UPDATE inbox_events SET attempt_count=?,state=?,next_attempt_at=? WHERE id=?',
          [count,count>=10?'UNMATCHED':'PENDING',new Date(now.valueOf()+5000),e.id]);
        return true;
      }
      const m = messages[0], next = advance(m.status,e.status);
      if (next !== m.status) await c.execute('UPDATE messages SET status=?,updated_at=?,last_status_at=GREATEST(last_status_at,?) WHERE id=?',[next,now,e.occurred_at,m.id]);
      await this.event(c,m.id,e.status,e.event_key,e.occurred_at,now,{applied:next!==m.status});
      await c.execute("UPDATE inbox_events SET state='DONE' WHERE id=?",[e.id]);
      return true;
    });
  }
}
