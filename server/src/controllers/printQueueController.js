const crypto = require('node:crypto');
const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { ensurePrintQueueTables } = require('../scripts/migrate-print-queue');
const {
  normalizeAgentCode,
  safeCompareKeys,
  validateTsplBase64Payload
} = require('../utils/printQueue');

const AGENT_ONLINE_THRESHOLD_SEC = 20;

async function getOrCreateAgentRow(agentCode) {
  await ensurePrintQueueTables();
  const code = normalizeAgentCode(agentCode);
  let rows = await query(
    `SELECT id, agent_code, agent_key, printer_share, machine_name, last_seen_at,
            TIMESTAMPDIFF(SECOND, last_seen_at, NOW()) AS seconds_since_seen
     FROM tsc_print_agents
     WHERE agent_code = ?
     LIMIT 1`,
    [code]
  );

  if (rows.length === 0) {
    const newKey = String(process.env.TSC_AGENT_KEY || '').trim() || crypto.randomBytes(24).toString('hex');
    await query(
      `INSERT IGNORE INTO tsc_print_agents (agent_code, agent_key) VALUES (?, ?)`,
      [code, newKey]
    );
    rows = await query(
      `SELECT id, agent_code, agent_key, printer_share, machine_name, last_seen_at,
              TIMESTAMPDIFF(SECOND, last_seen_at, NOW()) AS seconds_since_seen
       FROM tsc_print_agents
       WHERE agent_code = ?
       LIMIT 1`,
      [code]
    );
  }
  return rows[0];
}

function resolveEffectiveAgentKey(agentRow) {
  const envKey = String(process.env.TSC_AGENT_KEY || '').trim();
  return envKey || String(agentRow?.agent_key || '').trim();
}

function formatAgentStatus(agentRow) {
  const sec = agentRow?.seconds_since_seen;
  const validSec = typeof sec === 'number' && Number.isFinite(sec) && sec >= 0 ? sec : null;
  const online = validSec !== null && validSec <= AGENT_ONLINE_THRESHOLD_SEC;
  return {
    agentCode: agentRow?.agent_code || 'shop-te244',
    online,
    printerShare: agentRow?.printer_share || null,
    machineName: agentRow?.machine_name || null,
    lastSeenAt: agentRow?.last_seen_at || null,
    secondsSinceSeen: validSec
  };
}

async function verifyPrintAgentKey(req, res, next) {
  try {
    const agentCode = normalizeAgentCode(req.body?.agentCode || req.query?.agentCode);
    const providedKey = String(req.headers['x-print-agent-key'] || '').trim();
    const agentRow = await getOrCreateAgentRow(agentCode);
    const envKey = String(process.env.TSC_AGENT_KEY || '').trim();
    const dbKey = String(agentRow?.agent_key || '').trim();

    const matchesEnv = envKey ? safeCompareKeys(providedKey, envKey) : false;
    const matchesDb = dbKey ? safeCompareKeys(providedKey, dbKey) : false;

    if (!matchesEnv && !matchesDb) {
      return sendError(res, 'Unauthorized print agent key.', 401);
    }

    req.printAgent = agentRow;
    req.printAgentCode = agentCode;
    next();
  } catch (error) {
    next(error);
  }
}

async function getCloudPrintStatus(req, res, next) {
  try {
    const agentCode = normalizeAgentCode(req.query?.agentCode);
    const agentRow = await getOrCreateAgentRow(agentCode);

    const pendingRows = await query(
      `SELECT COUNT(*) AS pending_count
       FROM tsc_print_jobs
       WHERE agent_code = ? AND status IN ('pending', 'claimed')`,
      [agentCode]
    );

    const recentJobs = await query(
      `SELECT id, agent_code, total_labels, source_page, status, created_by_name,
              error_message, claimed_at, completed_at, created_at
       FROM tsc_print_jobs
       WHERE agent_code = ?
       ORDER BY id DESC
       LIMIT 10`,
      [agentCode]
    );

    return sendSuccess(res, {
      agent: formatAgentStatus(agentRow),
      agentKey: resolveEffectiveAgentKey(agentRow),
      pendingCount: Number(pendingRows[0]?.pending_count || 0),
      recentJobs
    });
  } catch (error) {
    next(error);
  }
}

async function enqueueCloudPrintJob(req, res, next) {
  try {
    await ensurePrintQueueTables();
    const agentCode = normalizeAgentCode(req.body?.agentCode);
    const validation = validateTsplBase64Payload(req.body?.bytesBase64);
    if (!validation.ok) {
      return sendError(res, validation.error, 400);
    }

    const totalLabels = Math.max(1, Math.min(5000, parseInt(req.body?.totalLabels, 10) || 1));
    const sourcePage = req.body?.sourcePage ? String(req.body.sourcePage).trim().slice(0, 64) : 'admin';

    const agentRow = await getOrCreateAgentRow(agentCode);

    const insertResult = await query(
      `INSERT INTO tsc_print_jobs (
         agent_code, bytes_base64, total_labels, source_page, status, created_by_user_id, created_by_name
       ) VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
      [
        agentCode,
        validation.bytesBase64,
        totalLabels,
        sourcePage,
        req.user?.id || null,
        req.user?.name || req.user?.email || 'Admin'
      ]
    );

    // Opportunistic cleanup of finished jobs older than 7 days
    query(
      `DELETE FROM tsc_print_jobs
       WHERE status IN ('printed', 'failed')
         AND created_at < DATE_SUB(NOW(), INTERVAL 7 DAY)
       LIMIT 200`
    ).catch(() => {});

    return sendSuccess(
      res,
      {
        job: {
          id: insertResult.insertId,
          agentCode,
          totalLabels,
          sourcePage,
          status: 'pending'
        },
        agent: formatAgentStatus(agentRow)
      },
      'TSPL print job queued for shop printer.',
      201
    );
  } catch (error) {
    next(error);
  }
}

async function getCloudPrintJobById(req, res, next) {
  try {
    await ensurePrintQueueTables();
    const jobId = parseInt(req.params.id, 10);
    if (!Number.isFinite(jobId) || jobId <= 0) {
      return sendError(res, 'Invalid print job id.', 400);
    }

    const rows = await query(
      `SELECT id, agent_code, total_labels, source_page, status, created_by_name,
              error_message, claimed_at, completed_at, created_at
       FROM tsc_print_jobs
       WHERE id = ?
       LIMIT 1`,
      [jobId]
    );

    if (rows.length === 0) {
      return sendError(res, 'Print job not found.', 404);
    }

    return sendSuccess(res, rows[0]);
  } catch (error) {
    next(error);
  }
}

async function rotatePrintAgentKey(req, res, next) {
  try {
    const agentCode = normalizeAgentCode(req.body?.agentCode);
    await getOrCreateAgentRow(agentCode);
    const nextKey = crypto.randomBytes(24).toString('hex');
    await query(
      `UPDATE tsc_print_agents SET agent_key = ? WHERE agent_code = ?`,
      [nextKey, agentCode]
    );
    const agentRow = await getOrCreateAgentRow(agentCode);
    return sendSuccess(
      res,
      {
        agent: formatAgentStatus(agentRow),
        agentKey: resolveEffectiveAgentKey(agentRow)
      },
      'Print agent key rotated.'
    );
  } catch (error) {
    next(error);
  }
}

async function pollNextPrintJob(req, res, next) {
  try {
    const agentCode = req.printAgentCode;
    const printerShare = req.body?.printerShare ? String(req.body.printerShare).trim().slice(0, 255) : null;
    const machineName = req.body?.machineName ? String(req.body.machineName).trim().slice(0, 128) : null;

    await query(
      `UPDATE tsc_print_agents
       SET last_seen_at = NOW(),
           printer_share = COALESCE(?, printer_share),
           machine_name = COALESCE(?, machine_name)
       WHERE agent_code = ?`,
      [printerShare, machineName, agentCode]
    );

    // Re-queue jobs that stayed claimed for > 60s without completion (e.g. PC rebooted mid-print)
    await query(
      `UPDATE tsc_print_jobs
       SET status = 'pending', claimed_at = NULL
       WHERE agent_code = ?
         AND status = 'claimed'
         AND claimed_at < DATE_SUB(NOW(), INTERVAL 60 SECOND)`,
      [agentCode]
    );

    const candidates = await query(
      `SELECT id, bytes_base64, total_labels, source_page, created_at
       FROM tsc_print_jobs
       WHERE agent_code = ? AND status = 'pending'
       ORDER BY id ASC
       LIMIT 1`,
      [agentCode]
    );

    if (candidates.length === 0) {
      return sendSuccess(res, { job: null });
    }

    const candidate = candidates[0];
    const claimResult = await query(
      `UPDATE tsc_print_jobs
       SET status = 'claimed', claimed_at = NOW()
       WHERE id = ? AND status = 'pending'`,
      [candidate.id]
    );

    if (claimResult.affectedRows !== 1) {
      return sendSuccess(res, { job: null });
    }

    return sendSuccess(res, {
      job: {
        id: candidate.id,
        bytesBase64: candidate.bytes_base64,
        totalLabels: candidate.total_labels,
        sourcePage: candidate.source_page,
        createdAt: candidate.created_at
      }
    });
  } catch (error) {
    next(error);
  }
}

async function completePrintJob(req, res, next) {
  try {
    const jobId = parseInt(req.params.id, 10);
    if (!Number.isFinite(jobId) || jobId <= 0) {
      return sendError(res, 'Invalid print job id.', 400);
    }
    const agentCode = req.printAgentCode;
    const isSuccess = req.body?.success !== false;
    const status = isSuccess ? 'printed' : 'failed';
    const errMsg = !isSuccess && req.body?.error ? String(req.body.error).trim().slice(0, 1000) : null;

    const result = await query(
      `UPDATE tsc_print_jobs
       SET status = ?, error_message = ?, completed_at = NOW()
       WHERE id = ? AND agent_code = ?`,
      [status, errMsg, jobId, agentCode]
    );

    if (result.affectedRows === 0) {
      return sendError(res, 'Print job not found for this agent.', 404);
    }

    return sendSuccess(res, { id: jobId, status });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  verifyPrintAgentKey,
  getCloudPrintStatus,
  enqueueCloudPrintJob,
  getCloudPrintJobById,
  rotatePrintAgentKey,
  pollNextPrintJob,
  completePrintJob
};
