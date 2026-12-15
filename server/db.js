import pg from 'pg';
import { SCHEMA_SQL } from './schema.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required. Add it to .env.local or to the deployment environment.');
}

// Supabase returns bigint/numeric as strings by default; the app uses them as numbers.
pg.types.setTypeParser(20, (value) => Number(value));
pg.types.setTypeParser(1700, (value) => Number(value));

const needsSsl = !/localhost|127\.0\.0\.1/.test(connectionString);

// Let the explicit ssl option below control verification; sslmode=require would
// otherwise make node-postgres enforce full certificate verification.
function withoutSslMode(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('uselibpqcompat');
    return parsed.toString();
  } catch {
    return url;
  }
}

export const pool = new pg.Pool({
  connectionString: withoutSslMode(connectionString),
  max: Number(process.env.PG_POOL_MAX || 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
  ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {})
});

// The routes use SQLite-style "?" placeholders; convert them for PostgreSQL.
const toPg = (sql) => {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
};

export async function query(sql, ...args) {
  return pool.query(toPg(sql), args);
}

export async function get(sql, ...args) {
  const { rows } = await pool.query(toPg(sql), args);
  return rows[0] ?? null;
}

export async function all(sql, ...args) {
  const { rows } = await pool.query(toPg(sql), args);
  return rows;
}

export async function run(sql, ...args) {
  const result = await pool.query(toPg(sql), args);
  return { rowCount: result.rowCount, rows: result.rows, lastInsertRowid: result.rows[0]?.id ?? null };
}

export async function tx(fn) {
  const client = await pool.connect();
  const t = {
    query: (sql, ...args) => client.query(toPg(sql), args),
    get: async (sql, ...args) => (await client.query(toPg(sql), args)).rows[0] ?? null,
    all: async (sql, ...args) => (await client.query(toPg(sql), args)).rows,
    run: async (sql, ...args) => {
      const result = await client.query(toPg(sql), args);
      return { rowCount: result.rowCount, rows: result.rows, lastInsertRowid: result.rows[0]?.id ?? null };
    }
  };
  try {
    await client.query('BEGIN');
    const out = await fn(t);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

let initPromise = null;

export function ready() {
  if (!initPromise) {
    initPromise = init().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function init() {
  if (process.env.AUTO_MIGRATE !== '0') {
    await pool.query(SCHEMA_SQL);
  }
  const row = await get('SELECT COUNT(*) AS n FROM users');
  if (row.n === 0) {
    const { seed } = await import('./seed.js');
    await seed();
  }
}

export const closePool = () => pool.end();
