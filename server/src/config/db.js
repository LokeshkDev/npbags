const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: 15,
  maxIdle: 10,
  idleTimeout: 60000,
  connectTimeout: 10000,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  decimalNumbers: true,
  timezone: process.env.DB_TIMEZONE || 'Z'
});

const SLOW_QUERY_MS = Number(process.env.DB_SLOW_QUERY_MS || 500);
const USE_PREPARED = process.env.DB_USE_PREPARED === 'true';

function sanitizeSqlValue(value, stats) {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    stats.count += 1;
    return null;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = sanitizeSqlValue(item, stats);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  if (
    value &&
    typeof value === 'object' &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value) &&
    !ArrayBuffer.isView(value) &&
    !(value instanceof RegExp)
  ) {
    let changed = false;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const next = sanitizeSqlValue(v, stats);
      if (next !== v) changed = true;
      out[k] = next;
    }
    return changed ? out : value;
  }
  return value;
}

function sanitizeSqlParams(params, sql) {
  if (!params) return [];
  const stats = { count: 0 };
  const sanitized = sanitizeSqlValue(params, stats);
  if (stats.count > 0) {
    const snippet = String(sql).replace(/\s+/g, ' ').trim().slice(0, 140);
    console.warn(`[DB Sanitized Non-Finite] Replaced ${stats.count} NaN/Infinity param(s) with NULL - SQL: ${snippet}`);
  }
  return sanitized;
}

async function runSql(executor, sql, params) {
  const start = env.nodeEnv !== 'test' ? Date.now() : 0;
  const safeParams = sanitizeSqlParams(params, sql);
  // pool.query avoids the extra remote PREPARE round-trip of pool.execute while remaining fully parameterized
  const [rows] = USE_PREPARED
    ? await executor.execute(sql, safeParams)
    : await executor.query(sql, safeParams);
  if (start && SLOW_QUERY_MS > 0) {
    const elapsed = Date.now() - start;
    if (elapsed >= SLOW_QUERY_MS) {
      console.warn(`[DB Slow Query] ${elapsed}ms - ${String(sql).replace(/\s+/g, ' ').trim().slice(0, 140)}`);
    }
  }
  return rows;
}

async function query(sql, params) {
  try {
    return await runSql(pool, sql, params);
  } catch (error) {
    console.error(`[DB Query Error] ${error.message} - SQL: ${sql}`);
    throw error;
  }
}

async function withTransaction(handler) {
  const connection = await pool.getConnection();
  const tx = {
    raw: connection,
    query: async (sql, params) => {
      return await runSql(connection, sql, params);
    }
  };

  try {
    await connection.beginTransaction();
    const result = await handler(tx);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('[DB Rollback Error]', rollbackError.message);
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function testConnection() {
  try {
    const connection = await pool.getConnection();
    console.log(`[DB] Connected successfully to MySQL (${env.db.host}:${env.db.port}/${env.db.database})`);
    connection.release();
    return true;
  } catch (error) {
    console.error(`[DB Connection Warning] Could not connect to MySQL at ${env.db.host}:${env.db.port} - ${error.message}`);
    return false;
  }
}

module.exports = {
  pool,
  query,
  withTransaction,
  testConnection
};

