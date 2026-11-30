# ms2 – Microservice 2: Immobilien

Dieser Service ist für die Verwaltung der Immobilien zuständig (Projekt 5: Immobilienplattform).

- **Verantwortung Phase A:** Teilgruppe A (Dev)
- **Verantwortung Phase B:** Teilgruppe B (Ops)

## Lokal ausführen

Node.js 20 und eine PostgreSQL-Datenbank für MS2 werden benötigt.
Setze `DATABASE_URL` auf die Verbindung zu dieser Datenbank. Der Service legt
seine Tabelle beim Start an, falls sie noch fehlt. `PORT` ist optional
(Standard: `3000`). Setze `MS1_URL` auf die Basis-URL von MS1, falls dessen API
nicht unter `http://localhost:3001` erreichbar ist.

```bash
npm ci
npm run dev
npm test
```

Die Tests benötigen keine laufende Datenbank und keinen laufenden MS1-Service.

## Monitoring (Metriken & Logs)

`GET /metrics` liefert Prometheus-Metriken im Textformat (`prom-client`, Ticket [team#24](https://github.com/m324-ap23a-team4/team/issues/24)):

- **Systemmetriken:** CPU (`process_cpu_*`), Speicher (`process_resident_memory_bytes`, `nodejs_heap_*`), Event-Loop (`nodejs_eventloop_lag_*`), Garbage Collection
- **HTTP-Metriken:** `http_requests_total{method, route, status_code, status_class}` und das Histogramm `http_request_duration_seconds`
- Alle Metriken tragen das Label `service="ms2"`. `route` ist die Route-Vorlage (z. B. `/ortschaften/:id`), nicht die konkrete URL. Unbekannte Pfade zählen als `unmatched`.

```text
http_requests_total{method="POST",route="/immobilien",status_code="201",status_class="2xx",service="ms2"} 1
```

Jeder Request (ausser `/metrics`) erzeugt eine JSON-Zeile auf stdout (`docker logs`). `level` ist `info` bei 2xx/3xx, `warn` bei 4xx und `error` bei 5xx:

```json
{"timestamp":"2026-11-30T09:50:32.455Z","level":"info","service":"ms2","method":"POST","path":"/immobilien","route":"/immobilien","status":201,"durationMs":27.58}
```
