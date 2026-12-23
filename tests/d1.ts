// @ts-expect-error The project has no Node types; Node's own SQLite stands in for Cloudflare D1.
import { DatabaseSync } from 'node:sqlite';
import type { D1, D1Result, D1Statement } from '../server/database';

/** An empty in-memory database with the parts of D1's interface the server uses. `plans` collects how SQLite looked things up. */
export function fakeD1(): { db: D1; sql: (q: string) => Record<string, unknown>[]; fail: (message: string | null) => void; plans: Set<string> } {
  const lite = new DatabaseSync(':memory:');
  let failing: string | null = null;
  const plans = new Set<string>();
  type Bound = D1Statement & { go: () => D1Result };
  const statement = (text: string, values: (string | number | null)[]): Bound => {
    const go = (): D1Result => {
      if (failing && /^\s*(INSERT|DELETE|UPDATE)/i.test(text)) throw new Error(`D1_ERROR: ${failing}`);
      const s = lite.prepare(text);
      const named = Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]));
      if (!/^\s*CREATE/i.test(text)) for (const step of lite.prepare(`EXPLAIN QUERY PLAN ${text}`).all()) plans.add((step as { detail: string }).detail);
      const results = (values.length ? s.all(named) : s.all()).map((r: object) => ({ ...r }));
      const written = /^\s*(INSERT|DELETE|UPDATE)/i.test(text) ? Number((lite.prepare('SELECT changes() AS n').get() as { n: number }).n) : 0;
      return { results, meta: { rows_read: results.length, rows_written: written, size_after: 4096 } };
    };
    return { bind: (...v) => statement(text, v), all: async () => go() as never, go };
  };
  return {
    db: {
      prepare: (text) => statement(text, []),
      batch: async (list) => {
        lite.exec('BEGIN');
        try {
          const out = list.map((s) => (s as Bound).go());
          lite.exec('COMMIT');
          return out as never;
        } catch (e) {
          lite.exec('ROLLBACK');
          throw e;
        }
      },
    },
    sql: (q) => lite.prepare(q).all().map((r: object) => ({ ...r })),
    fail: (m) => { failing = m; },
    plans,
  };
}
