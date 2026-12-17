import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
const base='http://127.0.0.1:'+(process.env.PORT||3000);
const headers={Authorization:'Bearer '+process.env.DEMO_API_KEY,'Content-Type':'application/json','Idempotency-Key':randomUUID()};
const response=await fetch(base+'/api/v1/messages',{method:'POST',headers,body:JSON.stringify({recipientAlias:'demo-customer',template:'order_update',language:'en_US',parameters:['DEMO-1042']})});
if(response.status!==202)throw Error('Enqueue failed: '+response.status);
const {id}=await response.json();
for(let attempt=0;attempt<30;attempt++){
 const r=await fetch(base+'/api/v1/messages/'+id,{headers});if(!r.ok)throw Error('Query failed');
 const message=await r.json();console.log(JSON.stringify(message));
 if(message.status==='READ'){const h=await fetch(base+'/api/v1/messages/'+id+'/events',{headers});console.log(JSON.stringify(await h.json(),null,2));process.exit(0);}
 if(['FAILED','UNCERTAIN'].includes(message.status))throw Error('Message did not complete');
 await sleep(1000);
}
throw Error('Demo timed out');
