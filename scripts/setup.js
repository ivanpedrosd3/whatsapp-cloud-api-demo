import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const secret=()=>randomBytes(24).toString('hex');
const lines=['PROVIDER_MODE=MOCK','DEMO_API_KEY='+secret(),'WEBHOOK_VERIFY_TOKEN='+secret(),'MOCK_WEBHOOK_SECRET='+secret(),'DB_PASSWORD='+secret(),'MYSQL_ROOT_PASSWORD='+secret(),'DB_USER=demo','DB_NAME=whatsapp_demo','DB_HOST=127.0.0.1'];
writeFileSync('.env',lines.join('\n')+'\n',{flag:'wx',mode:0o600});console.log('Generated .env (private).');
