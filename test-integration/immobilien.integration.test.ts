/**
 * Integrationstests für MS2 (Issue m324-ap23a-team4/team#15).
 *
 * Anders als die Unit-Tests in `test/` wird hier nichts gemockt:
 * - MS2 ruft einen **echt laufenden MS1** per HTTP auf (`GET /ortschaften/:id`).
 * - Die Immobilie wird in einer **echten PostgreSQL-16-Datenbank** (db-ms2) gespeichert.
 * MS2 greift dabei nie auf die Datenbank von MS1 zu (Database-per-Service).
 *
 * Isolation: Jeder Testlauf legt ein eigenes Schema `it_<zufall>` an und löscht es
 * am Ende wieder. Bestehende Daten bleiben unberührt.
 *
 * Ausführen: `npm run test:integration`
 * - `TEST_DATABASE_URL` (Standard: postgres://postgres:postgres@localhost:5434/postgres)
 * - `MS1_URL`           (Standard: http://localhost:3001) – MS1 muss laufen.
 */
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createApp, type Immobilie } from '../src/app';
import { createPostgresInsert, migrate } from '../src/db';

const DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5434/postgres';
const MS1_URL = (process.env.MS1_URL || 'http://localhost:3001').replace(/\/+$/, '');
const SCHEMA = `it_${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const HAUS = { typ: 'Haus', zimmer: 5.5, flaeche: 145, preis: 1250000, verkaufsdatum: null };

let pool: Pool;
let server: Server;
let baseUrl: string;

function postImmobilie(body: object) {
  return fetch(`${baseUrl}/immobilien`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * Erfasst über die echte MS1-API eine Ortschaft und liefert ihre ID.
 * Die PLZ ist zufällig; ist sie in MS1 schon vergeben, wird eine andere versucht.
 */
async function ortschaftInMs1Erfassen(): Promise<string> {
  for (let versuch = 0; versuch < 10; versuch++) {
    const response = await fetch(`${MS1_URL}/ortschaften`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Integrationstest-Ort',
        plz: String(randomInt(1000, 10000)),
        gruendungsdatum: '1899-05-15',
        einwohner: 1000,
      }),
    });
    const body = (await response.json()) as { id?: string; field?: string };
    if (response.status === 201 && body.id) return body.id;
    if (body.field !== 'plz') throw new Error(`MS1 hat die Ortschaft abgelehnt: ${JSON.stringify(body)}`);
  }
  throw new Error('Keine freie PLZ in MS1 gefunden.');
}

before(async () => {
  const health = await fetch(`${MS1_URL}/health`).catch(() => null);
  if (!health?.ok) {
    throw new Error(`MS1 ist unter ${MS1_URL} nicht erreichbar. Bitte MS1 starten (siehe README).`);
  }

  const admin = new Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  } catch (error) {
    throw new Error(`Keine Verbindung zu PostgreSQL unter ${DATABASE_URL}. Läuft die Test-Datenbank? (${error})`);
  } finally {
    await admin.end();
  }

  pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${SCHEMA}` });
  await migrate(pool);

  server = createApp({ ms1Url: MS1_URL, insert: createPostgresInsert(pool) }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await pool?.end();
});

describe('MS2 Integration: Immobilie erfassen mit echtem MS1 und PostgreSQL', () => {
  /**
   * Happy Path über beide Services.
   *
   * - Ausgangslage: Ortschaft wurde über die echte MS1-API erfasst.
   * - Aktion: `POST /immobilien` mit dieser `ortschaftId`.
   * - Erwartung: MS1 bestätigt per HTTP 200 → MS2 antwortet 201, und die Immobilie
   *   steht wirklich in der MS2-Datenbank.
   */
  test('speichert eine Immobilie, wenn MS1 die Ortschaft kennt (201)', async () => {
    const ortschaftId = await ortschaftInMs1Erfassen();

    const response = await postImmobilie({ ...HAUS, ortschaftId });
    assert.equal(response.status, 201);
    const immobilie = (await response.json()) as Immobilie;
    assert.deepEqual(immobilie, { id: immobilie.id, ...HAUS, ortschaftId });

    const rows = await pool.query(
      'SELECT typ, ortschaft_id, preis::float8 AS preis FROM immobilien WHERE id = $1',
      [immobilie.id],
    );
    assert.deepEqual(rows.rows, [{ typ: 'Haus', ortschaft_id: ortschaftId, preis: 1250000 }]);
  });

  /**
   * Sad Path: unbekannte Ortschaft.
   *
   * - Ausgangslage: Die zufällige `ortschaftId` existiert in MS1 nicht.
   * - Aktion: `POST /immobilien` mit dieser ID.
   * - Erwartung: MS1 antwortet 404 → MS2 antwortet 400 mit `field: "ortschaftId"`,
   *   und in der MS2-Datenbank wird nichts gespeichert.
   */
  test('lehnt eine in MS1 unbekannte Ortschaft ab (400)', async () => {
    const ortschaftId = randomUUID();

    const response = await postImmobilie({ ...HAUS, ortschaftId });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'Validierungsfehler: Angegebene Ortschaft existiert nicht in MS1.',
      field: 'ortschaftId',
    });

    const count = await pool.query('SELECT COUNT(*)::int AS n FROM immobilien WHERE ortschaft_id = $1', [ortschaftId]);
    assert.equal(count.rows[0].n, 0);
  });
});
