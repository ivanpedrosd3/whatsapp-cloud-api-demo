import { setTimeout as sleep } from 'node:timers/promises';
import { config } from './config/index.js';
import { createPool,MysqlRepository } from './adapters/mysql.js';
import { MockProvider,MetaTestProvider } from './adapters/providers.js';
import { processOutbox } from './application/worker.js';
import { ingestWebhook } from './http/app.js';
const settings=config(),pool=createPool(settings.db),repo=new MysqlRepository(pool);
const provider=settings.mode==='MOCK'?new MockProvider():new MetaTestProvider(settings);
let running=true;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{running=false;});
console.log(JSON.stringify({event:'worker_started',mode:settings.mode}));
while(running) {
  try {
    const out=await processOutbox(repo,provider,settings,{dispatch:(raw,signature)=>ingestWebhook(repo,settings,raw,signature)});
    const inbox=await repo.processInbox();
    if(!out&&!inbox)await sleep(500);
  } catch { console.error(JSON.stringify({event:'worker_iteration_failed'}));await sleep(2000); }
}
await pool.end();
