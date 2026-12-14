import type { Pool } from 'pg';
import type { Immobilie } from './app';

/**
 * Legt die Tabelle `immobilien` an, falls sie noch fehlt.
 * Wird beim Start (`server.ts`) und von den Integrationstests verwendet.
 */
export async function migrate(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS immobilien (
      id UUID PRIMARY KEY,
      typ TEXT NOT NULL,
      zimmer DOUBLE PRECISION NOT NULL CHECK (zimmer > 0),
      flaeche DOUBLE PRECISION NOT NULL CHECK (flaeche > 0),
      ortschaft_id UUID NOT NULL,
      preis NUMERIC NOT NULL CHECK (preis > 0),
      verkaufsdatum DATE
    )
  `);
}

/** Speichert eine Immobilie in der MS2-Datenbank (US3). */
export function createPostgresInsert(pool: Pool) {
  return async ({ id, typ, zimmer, flaeche, ortschaftId, preis, verkaufsdatum }: Immobilie): Promise<void> => {
    await pool.query(
      `INSERT INTO immobilien (id, typ, zimmer, flaeche, ortschaft_id, preis, verkaufsdatum)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, typ, zimmer, flaeche, ortschaftId, preis, verkaufsdatum],
    );
  };
}
