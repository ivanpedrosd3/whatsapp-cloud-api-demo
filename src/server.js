import { config } from './config/index.js';
import { createPool,MysqlRepository } from './adapters/mysql.js';
import { createApp } from './http/app.js';
const settings=config(), pool=createPool(settings.db);
const server=createApp(new MysqlRepository(pool),settings).listen(settings.port,settings.host,()=>console.log(JSON.stringify({event:'api_started',mode:settings.mode,port:settings.port})));
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(async()=>{await pool.end();process.exit(0);}));
