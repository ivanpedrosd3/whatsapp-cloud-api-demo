import { readFile } from 'node:fs/promises';
import { config } from '../src/config/index.js';
import { createPool } from '../src/adapters/mysql.js';
const pool=createPool(config().db);
try {
  const sql=await readFile(new URL('../migrations/001_initial.sql',import.meta.url),'utf8');
  for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await pool.query(statement);
  console.log('Migration complete');
} finally {await pool.end();}
