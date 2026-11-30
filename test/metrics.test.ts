/**
 * Unit-Tests für Z3-1: Prometheus-Metriken und strukturiertes Logging (Issue m324-ap23a-team4/team#24).
 *
 * Die App läuft ohne Datenbank und mit gemocktem MS1-Aufruf. Jede App hat ihre
 * eigene Metrik-Registry, und die Logs werden in einem Array gesammelt.
 *
 * Ausführen: `npm test`
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/app';
import type { RequestLogEntry } from '../src/observability';

const valid = {
  typ: 'Haus', zimmer: 5.5, flaeche: 145,
  ortschaftId: 'c3f8a4b2-9d1e-4f7a-8b2c-1e4d5a6b7c8d',
  preis: 1250000, verkaufsdatum: null,
};

async function setup(t: TestContext, ms1Status = 200) {
  const logs: RequestLogEntry[] = [];
  const app = createApp({
    ms1Url: 'http://ms1.local:3000',
    request: async () => new Response(null, { status: ms1Status }),
    async insert() {},
    log: (entry) => logs.push(entry),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: object) => fetch(`${baseUrl}/immobilien`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { logs, baseUrl, post };
}

/**
 * `GET /metrics` liefert gültige Prometheus-Metriken.
 *
 * - Aktion: `GET /metrics` ohne vorherige Requests.
 * - Erwartung: 200 im Prometheus-Textformat (`text/plain; version=0.0.4`) mit
 *   Standard-Systemmetriken (CPU, RAM, Event-Loop) und dem Label `service="ms2"`.
 */
test('GET /metrics liefert Prometheus-Systemmetriken (200)', async (t) => {
  const { baseUrl } = await setup(t);
  const response = await fetch(`${baseUrl}/metrics`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/plain; version=0\.0\.4/);
  const body = await response.text();
  assert.match(body, /^# TYPE process_cpu_user_seconds_total counter$/m);
  assert.match(body, /^process_resident_memory_bytes\{service="ms2"\} \d+/m);
  assert.match(body, /^nodejs_eventloop_lag_seconds\{service="ms2"\} /m);
  assert.match(body, /^# TYPE http_requests_total counter$/m);
  assert.match(body, /^# TYPE http_request_duration_seconds histogram$/m);
});

/**
 * HTTP-Metriken zählen Requests pro Route und Statusklasse.
 *
 * - Aktion: `GET /health` (200), gültiges `POST /immobilien` (201),
 *   `POST /immobilien` mit Preis 0 (400) und `GET /gibt-es-nicht` (404).
 * - Erwartung: Zähler mit `status_class` 2xx/4xx, unbekannte Pfade unter
 *   `unmatched`, Antwortzeiten im Histogramm. `/metrics` selbst wird nicht gezählt.
 */
test('zählt Requests nach Route und Statusklasse (2xx/4xx)', async (t) => {
  const { baseUrl, post } = await setup(t);
  await (await fetch(`${baseUrl}/health`)).text();
  await (await post(valid)).text();
  await (await post({ ...valid, preis: 0 })).text();
  await (await fetch(`${baseUrl}/gibt-es-nicht`)).text();
  await (await fetch(`${baseUrl}/metrics`)).text();

  const body = await (await fetch(`${baseUrl}/metrics`)).text();
  const zeile = (labels: string) => new RegExp(`^http_requests_total\\{${labels},service="ms2"\\} (\\d+)$`, 'm');

  assert.match(body, zeile('method="GET",route="/health",status_code="200",status_class="2xx"'));
  assert.match(body, zeile('method="POST",route="/immobilien",status_code="201",status_class="2xx"'));
  assert.match(body, zeile('method="POST",route="/immobilien",status_code="400",status_class="4xx"'));
  assert.match(body, zeile('method="GET",route="unmatched",status_code="404",status_class="4xx"'));
  assert.doesNotMatch(body, /route="\/metrics"/);
  // Histogramm: genau eine Messung für den erfolgreichen POST (Reihenfolge der Labels ist egal)
  assert.match(body, /^http_request_duration_seconds_count\{(?=[^}]*route="\/immobilien")(?=[^}]*status_code="201")[^}]*\} 1$/m);
});

/**
 * Strukturiertes Request-Logging.
 *
 * - Aktion: gültiges `POST /immobilien` und eines mit unbekannter Ortschaft (MS1-Mock liefert 404).
 * - Erwartung: Pro Request genau ein Log-Eintrag mit Timestamp, Service, Methode,
 *   Pfad, Route, Status und Dauer in ms. 4xx-Antworten haben `level: "warn"`.
 */
test('schreibt pro Request einen strukturierten JSON-Log-Eintrag', async (t) => {
  const ok = await setup(t, 200);
  await (await ok.post(valid)).text();
  const unbekannt = await setup(t, 404);
  await (await unbekannt.post(valid)).text();

  assert.equal(ok.logs.length, 1);
  const [created] = ok.logs;
  assert.deepEqual(Object.keys(created).sort(), ['durationMs', 'level', 'method', 'path', 'route', 'service', 'status', 'timestamp']);
  assert.equal(new Date(created.timestamp).toISOString(), created.timestamp);
  assert.deepEqual(
    { service: created.service, level: created.level, method: created.method, path: created.path, route: created.route, status: created.status },
    { service: 'ms2', level: 'info', method: 'POST', path: '/immobilien', route: '/immobilien', status: 201 },
  );
  assert.ok(created.durationMs >= 0);

  assert.equal(unbekannt.logs.length, 1);
  assert.equal(unbekannt.logs[0].status, 400);
  assert.equal(unbekannt.logs[0].level, 'warn');
});
