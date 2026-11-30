import 'dotenv/config';
import { Pool } from 'pg';
import { createApp } from './app';
import { createPostgresInsert, migrate } from './db';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });

async function start() {
  await migrate(pool);

  const app = createApp({
    ms1Url: process.env.MS1_URL || 'http://localhost:3001',
    insert: createPostgresInsert(pool),
  });

  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`MS2 hört auf Port ${port}`));
}

pool.on('error', (error) => console.error('MS2-Datenbankverbindung unterbrochen', error));
start().catch(async (error) => {
  console.error('MS2 konnte nicht gestartet werden', error);
  await pool.end();
  process.exitCode = 1;
});
