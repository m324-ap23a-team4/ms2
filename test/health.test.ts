/**
 * Unit-Tests für den Versions-Nachweis in GET /health (Issue m324-ap23a-team4/team#33).
 *
 * Auf AWS zeigt `version` live, welches Artefakt (`sha-<7>`) läuft.
 * Ausführen: `npm test`
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/app';

async function getHealth(t: TestContext, appVersion: string | undefined) {
  const before = process.env.APP_VERSION;
  if (appVersion === undefined) delete process.env.APP_VERSION;
  else process.env.APP_VERSION = appVersion;
  t.after(() => {
    if (before === undefined) delete process.env.APP_VERSION;
    else process.env.APP_VERSION = before;
  });

  const server = createApp({ ms1Url: 'http://ms1.local:3000', request: async () => new Response(null, { status: 200 }), async insert() {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/health`);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/**
 * Version aus der Umgebung.
 *
 * - Ausgangslage: `APP_VERSION=sha-1a2b3c4` (so setzt es das Image bzw. docker-compose.prod.yml).
 * - Aktion: `GET /health`
 * - Erwartung: 200 mit `status: "ok"`, `service: "ms2"` und `version: "sha-1a2b3c4"`.
 */
test('GET /health zeigt die laufende Artefakt-Version', async (t) => {
  const { status, body } = await getHealth(t, 'sha-1a2b3c4');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'ms2');
  assert.equal(body.version, 'sha-1a2b3c4');
});

/**
 * Fallback ohne gesetzte Version.
 *
 * - Ausgangslage: `APP_VERSION` ist nicht gesetzt (lokale Entwicklung mit `npm run dev`).
 * - Aktion: `GET /health`
 * - Erwartung: 200 mit `version: "dev"`.
 */
test('GET /health meldet "dev", wenn keine Version gesetzt ist', async (t) => {
  const { status, body } = await getHealth(t, undefined);
  assert.equal(status, 200);
  assert.equal(body.version, 'dev');
});
