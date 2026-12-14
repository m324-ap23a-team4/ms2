import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

/** Ein strukturierter Request-Log-Eintrag (eine JSON-Zeile pro Request). */
export interface RequestLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  service: string;
  method: string;
  path: string;
  route: string;
  status: number;
  durationMs: number;
}

export type RequestLogger = (entry: RequestLogEntry) => void;

/** Standard-Logger: schreibt jeden Eintrag als einzelne JSON-Zeile nach stdout. */
export const jsonLogger: RequestLogger = (entry) => {
  console.log(JSON.stringify(entry));
};

export interface Observability {
  /** Eigene Registry pro App, damit Tests sich nicht gegenseitig beeinflussen. */
  registry: Registry;
  /** Misst und loggt jeden Request (ausser `/metrics`). Muss als erste Middleware laufen. */
  middleware: RequestHandler;
  /** Handler für `GET /metrics` im Prometheus-Textformat. */
  metricsHandler: RequestHandler;
}

/**
 * Liefert die Route-Vorlage statt der rohen URL, z. B. `/ortschaften/:id`.
 * So entsteht pro Endpunkt nur eine Zeitreihe, nicht eine pro ID.
 * Requests ohne passende Route (404) werden als `unmatched` gezählt.
 */
function routeLabel(req: Request): string {
  const routePath = req.route?.path;
  if (typeof routePath !== 'string') return 'unmatched';
  const full = `${req.baseUrl}${routePath === '/' && req.baseUrl ? '' : routePath}`;
  return full || '/';
}

/**
 * Prometheus-Metriken und strukturiertes Request-Logging (Z3-1, team#24).
 *
 * - Standard-Systemmetriken von `prom-client` (CPU, RAM, Event-Loop, Heap, GC)
 * - `http_requests_total{method,route,status_code,status_class}`
 * - `http_request_duration_seconds` (Histogramm der Antwortzeiten)
 */
export function createObservability(service: string, log: RequestLogger = jsonLogger): Observability {
  const registry = new Registry();
  registry.setDefaultLabels({ service });
  collectDefaultMetrics({ register: registry });

  const requests = new Counter({
    name: 'http_requests_total',
    help: 'Anzahl HTTP-Requests nach Methode, Route und Statuscode',
    labelNames: ['method', 'route', 'status_code', 'status_class'] as const,
    registers: [registry],
  });

  const duration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Antwortzeit der HTTP-Requests in Sekunden',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  const middleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/metrics') return next();
    const start = process.hrtime.bigint();
    // Pfad jetzt festhalten: in Routern ist req.path später relativ zum Mount-Punkt.
    const path = req.path;

    res.on('finish', () => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      const route = routeLabel(req);
      const status = res.statusCode;
      const statusCode = String(status);

      requests.inc({ method: req.method, route, status_code: statusCode, status_class: `${Math.floor(status / 100)}xx` });
      duration.observe({ method: req.method, route, status_code: statusCode }, seconds);

      log({
        timestamp: new Date().toISOString(),
        level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
        service,
        method: req.method,
        path,
        route,
        status,
        durationMs: Math.round(seconds * 1000 * 100) / 100,
      });
    });

    next();
  };

  const metricsHandler: RequestHandler = async (_req, res, next) => {
    try {
      res.set('Content-Type', registry.contentType);
      res.end(await registry.metrics());
    } catch (error) {
      next(error);
    }
  };

  return { registry, middleware, metricsHandler };
}
