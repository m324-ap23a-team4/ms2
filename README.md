# ms2 – Microservice 2: Immobilien

Dieser Service ist für die Verwaltung der Immobilien zuständig (Projekt 5: Immobilienplattform).

- **Entwicklung (Dev):** Service-Code, Unit-Tests und Dockerfile
- **Betrieb (Ops):** Docker Compose, Deployment und Betriebsdokumentation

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

Die Unit-Tests (`npm test`) benötigen keine laufende Datenbank und keinen laufenden MS1-Service.

## Integrationstests

`npm run test:integration` testet MS2 mit einem echt laufenden MS1 und einer
echten PostgreSQL-16-Datenbank (Ordner `test-integration/`). Jeder Lauf
verwendet ein eigenes Schema und räumt danach auf.

```bash
docker run -d --name it-db-ms1 -p 5433:5432 -e POSTGRES_PASSWORD=postgres postgres:16-alpine
docker run -d --name it-db-ms2 -p 5434:5432 -e POSTGRES_PASSWORD=postgres postgres:16-alpine
# im ms1-Repo: MS1 starten
DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres PORT=3001 npm run dev
# im ms2-Repo
npm run test:integration
```

`TEST_DATABASE_URL` (Standard: `postgres://postgres:postgres@localhost:5434/postgres`)
und `MS1_URL` (Standard: `http://localhost:3001`) überschreiben die Verbindungen.
In GitHub Actions baut und startet der Workflow `integration.yml` MS1 selbst.
Details: [team/docs/p3-ci-artefakte.md](https://github.com/m324-ap23a-team4/team/blob/main/docs/p3-ci-artefakte.md).

## Health-Check und Version

`GET /health` liefert den Zustand des Service und die laufende Artefakt-Version:

```json
{ "status": "ok", "service": "ms2", "version": "sha-a1b2c3d" }
```

`version` kommt aus der Umgebungsvariable `APP_VERSION`. Die CI setzt sie beim
Image-Build auf den Tag `sha-<7>`, `docker-compose.prod.yml` im Repo `infra`
setzt sie beim Deployment auf den ausgerollten Tag. Lokal ohne `APP_VERSION`
steht dort `dev`. Der Smoke-Test (`infra/scripts/smoke-test.sh`) vergleicht
diesen Wert nach jedem Deployment und Rollback mit dem erwarteten Tag.
