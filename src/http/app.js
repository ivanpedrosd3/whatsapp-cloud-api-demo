import express from 'express';
import { randomUUID } from 'node:crypto';
import { AppError, equalSecret, validateMessage, verifySignature, normalizeWebhook } from '../domain/messages.js';
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res)).catch(next);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function ingestWebhook(repo,config,raw,signature) {
  if (!verifySignature(raw,signature,config.webhookSecret)) throw new AppError(403,'INVALID_SIGNATURE','Invalid webhook signature');
  let body;
  try { body=JSON.parse(raw.toString('utf8')); } catch { throw new AppError(400,'INVALID_JSON','Invalid JSON'); }
  await repo.ingest(normalizeWebhook(body,config.mode,config.phoneId));
}
export function createApp(repo,config) {
  const app=express(); app.disable('x-powered-by');
  app.use((req,res,next)=>{res.locals.requestId=randomUUID();res.set('X-Request-Id',res.locals.requestId);res.set('Cache-Control','no-store');next();});
  // Local single-process limit; public use requires infrastructure-grade limits.
  const limits = new Map();
  app.use((req,res,next)=>{
    const now=Date.now(), bucket=req.ip || 'unknown';
    if (limits.size>=1024 && !limits.has(bucket)) return next(new AppError(429,'RATE_LIMIT','Too many requests'));
    let limit=limits.get(bucket);
    if (!limit || limit.until<=now) { limit={until:now+60000,count:0};limits.set(bucket,limit); }
    if (++limit.count>120) return next(new AppError(429,'RATE_LIMIT','Too many requests'));
    if (limits.size>100) for (const [k,v] of limits) if(v.until<=now)limits.delete(k);
    next();
  });
  app.get('/health/live',(_req,res)=>res.json({status:'ok'}));
  app.get('/health/ready',asyncRoute(async(_req,res)=>{await repo.ready();res.json({status:'ready'});}));
  app.get('/webhooks/whatsapp',(req,res,next)=>{
    const { 'hub.mode':mode,'hub.verify_token':token,'hub.challenge':challenge }=req.query;
    if (mode!=='subscribe'||!equalSecret(token,config.verifyToken)||typeof challenge!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(challenge))
      return next(new AppError(403,'INVALID_CHALLENGE','Verification denied'));
    res.type('text/plain').send(challenge);
  });
  // Raw bytes must be captured BEFORE the general JSON parser.
  app.post('/webhooks/whatsapp',express.raw({type:'application/json',limit:'256kb',inflate:false}),asyncRoute(async(req,res)=>{
    await ingestWebhook(repo,config,req.body,req.get('X-Hub-Signature-256'));res.sendStatus(200);
  }));
  app.use('/api/v1',(req,_res,next)=>{
    if (!equalSecret(req.get('authorization'), 'Bearer '+config.apiKey)) return next(new AppError(401,'UNAUTHORIZED','Unauthorized'));
    next();
  },express.json({limit:'16kb',strict:true}));
  app.post('/api/v1/messages',asyncRoute(async(req,res)=>{
    res.status(202).json(await repo.enqueue(validateMessage(req.body,req.get('Idempotency-Key')),config.mode));
  }));
  async function requireMessage(req) {
    if (!uuid.test(req.params.id)) throw new AppError(404,'NOT_FOUND','Message not found');
    const value=await repo.get(req.params.id,config.mode);
    if (!value) throw new AppError(404,'NOT_FOUND','Message not found');
    return value;
  }
  app.get('/api/v1/messages/:id',asyncRoute(async(req,res)=>res.json(await requireMessage(req))));
  app.get('/api/v1/messages/:id/events',asyncRoute(async(req,res)=>{
    await requireMessage(req);
    const limit=Number(req.query.limit??50),offset=Number(req.query.offset??0);
    if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>10000)
      throw new AppError(400,'INVALID_PAGINATION','Invalid pagination');
    res.json({items:await repo.history(req.params.id,config.mode,limit,offset),limit,offset});
  }));
  app.use((_req,_res,next)=>next(new AppError(404,'NOT_FOUND','Route not found')));
  app.use((err,_req,res,_next)=>{
    const explicit=err instanceof AppError;
    const status=explicit?err.status:err.type==='entity.too.large'?413:err.type==='entity.parse.failed'?400:err.status===415?415:503;
    const code=explicit?err.code:status===413?'BODY_TOO_LARGE':status===400?'INVALID_JSON':status===415?'UNSUPPORTED_CONTENT':'SERVICE_UNAVAILABLE';
    res.status(status).json({error:{code,message:explicit?err.message:'Request could not be processed',requestId:res.locals.requestId}});
  });
  return app;
}
