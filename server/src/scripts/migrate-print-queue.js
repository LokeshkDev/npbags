const crypto = require('node:crypto');
const { query } = require('../config/db');
const { DEFAULT_AGENT_CODE } = require('../utils/printQueue');

let ensurePromise = null;
let tablesVerified = false;

async function ensurePrintQueueTables() {
  if (tablesVerified) return;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    await query(`
      CREATE TABLE IF NOT EXISTS tsc_print_agents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        agent_code VARCHAR(64) NOT NULL UNIQUE,
        agent_key VARCHAR(128) NOT NULL,
        printer_share VARCHAR(255) NULL,
        machine_name VARCHAR(128) NULL,
        last_seen_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS tsc_print_jobs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        agent_code VARCHAR(64) NOT NULL DEFAULT 'shop-te244',
        bytes_base64 MEDIUMTEXT NOT NULL,
        total_labels INT NOT NULL DEFAULT 1,
        source_page VARCHAR(64) NULL,
        status ENUM('pending', 'claimed', 'printed', 'failed') NOT NULL DEFAULT 'pending',
        created_by_user_id INT NULL,
        created_by_name VARCHAR(128) NULL,
        error_message TEXT NULL,
        claimed_at DATETIME NULL,
        completed_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_tsc_jobs_agent_status (agent_code, status, created_at)
      )
    `);

    const envKey = String(process.env.TSC_AGENT_KEY || '').trim();
    const initialKey = envKey || crypto.randomBytes(24).toString('hex');
    await query(
      `INSERT IGNORE INTO tsc_print_agents (agent_code, agent_key) VALUES (?, ?)`,
      [DEFAULT_AGENT_CODE, initialKey]
    );

    tablesVerified = true;
  })().finally(() => {
    ensurePromise = null;
  });

  return ensurePromise;
}

module.exports = {
  ensurePrintQueueTables
};
