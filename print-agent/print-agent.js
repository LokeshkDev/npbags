const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const AGENT_CONFIG_PATH = path.resolve(__dirname, 'agent-config.json');

function parseEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = {};
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      parsed[key] = val;
    }
    return parsed;
  } catch {
    return {};
  }
}

function readJsonConfig(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, 'utf8');
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '');
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 2) {
      const k = arg.slice(2, eq).trim();
      const v = arg.slice(eq + 1).trim();
      out[k] = v;
    } else {
      const k = arg.slice(2).trim();
      const next = argv[i + 1];
      if (next && !String(next).startsWith('--')) {
        out[k] = String(next).trim();
        i += 1;
      } else {
        out[k] = true;
      }
    }
  }
  return out;
}

function normalizeCloudApiBase(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  return /\/api$/i.test(clean) ? clean : `${clean}/api`;
}

const cli = parseCliArgs(process.argv.slice(2));
const serverEnv = parseEnvFile(path.resolve(__dirname, '../server/.env'));
const localEnv = parseEnvFile(path.resolve(__dirname, '.env'));
const savedConfig = readJsonConfig(AGENT_CONFIG_PATH);

const agentUrlFromEnv =
  cli.localUrl ||
  process.env.TSC_LOCAL_AGENT_URL ||
  localEnv.TSC_LOCAL_AGENT_URL ||
  serverEnv.TSC_LOCAL_AGENT_URL ||
  '';
let parsedAgentPort = 9876;
if (agentUrlFromEnv) {
  try {
    const u = new URL(agentUrlFromEnv);
    if (u.port) parsedAgentPort = parseInt(u.port, 10) || 9876;
  } catch {}
}

const HOST = '127.0.0.1';
const PORT =
  parseInt(
    cli.port ||
      process.env.TSC_AGENT_PORT ||
      localEnv.TSC_AGENT_PORT ||
      String(parsedAgentPort),
    10
  ) || 9876;

const PRINTER_SHARE =
  cli.share ||
  process.env.TSC_PRINTER_SHARE ||
  localEnv.TSC_PRINTER_SHARE ||
  savedConfig.printerShare ||
  serverEnv.TSC_PRINTER_SHARE ||
  '\\\\localhost\\TSC_TE244';

const CLOUD_API_URL = normalizeCloudApiBase(
  cli.cloud ||
    process.env.TSC_CLOUD_URL ||
    localEnv.TSC_CLOUD_URL ||
    savedConfig.cloudUrl ||
    ''
);

const CLOUD_AGENT_KEY = String(
  cli.key ||
    process.env.TSC_AGENT_KEY ||
    localEnv.TSC_AGENT_KEY ||
    savedConfig.agentKey ||
    serverEnv.TSC_AGENT_KEY ||
    ''
).trim();

const CLOUD_AGENT_CODE = String(
  cli.agent ||
    process.env.TSC_AGENT_CODE ||
    localEnv.TSC_AGENT_CODE ||
    savedConfig.agentCode ||
    'shop-te244'
).trim();

const CLOUD_POLL_INTERVAL_MS = Math.max(
  1000,
  parseInt(cli.interval || process.env.TSC_POLL_INTERVAL_MS || localEnv.TSC_POLL_INTERVAL_MS || '2000', 10) || 2000
);

if ((cli.save || cli.setup) && CLOUD_API_URL && CLOUD_AGENT_KEY) {
  try {
    fs.writeFileSync(
      AGENT_CONFIG_PATH,
      JSON.stringify(
        {
          cloudUrl: CLOUD_API_URL,
          agentKey: CLOUD_AGENT_KEY,
          agentCode: CLOUD_AGENT_CODE,
          printerShare: PRINTER_SHARE
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log(`[NPGrand TSC TE244 Print Agent] Saved cloud config to ${AGENT_CONFIG_PATH}`);
  } catch (err) {
    console.warn(`[NPGrand TSC TE244 Print Agent] Could not save ${AGENT_CONFIG_PATH}: ${err.message}`);
  }
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  // Required by Chromium Private Network Access (PNA) when https:// admin panel calls http://127.0.0.1
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

function sendJson(req, res, statusCode, payload) {
  setCorsHeaders(req, res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sanitizePrinterShare(share) {
  return String(share || PRINTER_SHARE).replace(/["&|><^%;]/g, '').trim() || PRINTER_SHARE;
}

function sendRawBytesToWindowsPrinter(buffer, printerShare = PRINTER_SHARE) {
  return new Promise((resolve, reject) => {
    const safeShare = sanitizePrinterShare(printerShare);
    const tmpFile = path.join(
      os.tmpdir(),
      `npgrand-tspl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.prn`
    );

    fs.writeFile(tmpFile, buffer, (writeErr) => {
      if (writeErr) {
        return reject(writeErr);
      }

      execFile(
        'cmd.exe',
        ['/d', '/s', '/c', `copy /b "${tmpFile}" "${safeShare}"`],
        { windowsHide: true, windowsVerbatimArguments: true, timeout: 15000 },
        (execErr, stdout, stderr) => {
          fs.unlink(tmpFile, () => {});
          const outText = String(stdout || '').trim();
          const errText = String(stderr || '').trim();
          if (execErr || /0 file\(s\) copied/i.test(outText)) {
            const msg = errText || outText || execErr?.message || `Printer spool failed (${safeShare})`;
            return reject(new Error(msg));
          }
          resolve({ stdout: outText });
        }
      );
    });
  });
}

let cloudConnected = null;
let cloudPollingActive = false;

async function reportCloudJobCompletion(jobId, success, errorMessage = '') {
  if (!CLOUD_API_URL || !CLOUD_AGENT_KEY) return;
  try {
    await fetch(`${CLOUD_API_URL}/barcodes/print-agent/jobs/${jobId}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Print-Agent-Key': CLOUD_AGENT_KEY
      },
      body: JSON.stringify({
        agentCode: CLOUD_AGENT_CODE,
        success,
        error: errorMessage || null
      }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
    });
  } catch (err) {
    console.warn(`[Cloud Print] Failed to report completion for job #${jobId}: ${err.message}`);
  }
}

async function pollCloudPrintQueueOnce() {
  if (!CLOUD_API_URL || !CLOUD_AGENT_KEY || cloudPollingActive) return;
  cloudPollingActive = true;
  try {
    const res = await fetch(`${CLOUD_API_URL}/barcodes/print-agent/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Print-Agent-Key': CLOUD_AGENT_KEY
      },
      body: JSON.stringify({
        agentCode: CLOUD_AGENT_CODE,
        printerShare: PRINTER_SHARE,
        machineName: os.hostname()
      }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.success === false) {
      throw new Error(payload?.message || `HTTP ${res.status}`);
    }

    if (cloudConnected !== true) {
      cloudConnected = true;
      console.log(`[Cloud Print] Connected to ${CLOUD_API_URL} as agent "${CLOUD_AGENT_CODE}" (${os.hostname()})`);
    }

    const job = payload?.data?.job;
    if (job && job.id && job.bytesBase64) {
      const tsplBuffer = Buffer.from(String(job.bytesBase64).trim(), 'base64');
      console.log(`[Cloud Print] Printing job #${job.id} (${job.totalLabels || 1} label(s), source: ${job.sourcePage || 'admin'})...`);
      try {
        await sendRawBytesToWindowsPrinter(tsplBuffer, PRINTER_SHARE);
        await reportCloudJobCompletion(job.id, true);
        console.log(`[Cloud Print] Job #${job.id} printed cleanly.`);
      } catch (printErr) {
        console.error(`[Cloud Print] Job #${job.id} spool error: ${printErr.message}`);
        await reportCloudJobCompletion(job.id, false, printErr.message);
      }
    }
  } catch (err) {
    if (cloudConnected !== false) {
      cloudConnected = false;
      console.warn(`[Cloud Print] Offline (${CLOUD_API_URL}): ${err.message}`);
    }
  } finally {
    cloudPollingActive = false;
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    sendJson(req, res, 200, {
      ok: true,
      model: 'TSC_TE244',
      printerShare: PRINTER_SHARE,
      port: PORT,
      cloudEnabled: Boolean(CLOUD_API_URL && CLOUD_AGENT_KEY),
      cloudConnected: cloudConnected === true,
      agentCode: CLOUD_AGENT_CODE
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/print-tag') {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > 2 * 1024 * 1024) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', async () => {
      try {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        const body = JSON.parse(rawBody || '{}');
        let tsplBuffer = null;

        if (typeof body.bytesBase64 === 'string' && body.bytesBase64.trim()) {
          tsplBuffer = Buffer.from(body.bytesBase64.trim(), 'base64');
        } else if (typeof body.tspl === 'string' && body.tspl.trim()) {
          tsplBuffer = Buffer.from(body.tspl, 'latin1');
        }

        if (!tsplBuffer || tsplBuffer.length === 0) {
          sendJson(req, res, 400, { success: false, error: 'Missing TSPL payload (bytesBase64 or tspl)' });
          return;
        }

        const targetShare = typeof body.printerShare === 'string' && body.printerShare.trim()
          ? body.printerShare.trim()
          : PRINTER_SHARE;

        const result = await sendRawBytesToWindowsPrinter(tsplBuffer, targetShare);
        sendJson(req, res, 200, {
          success: true,
          message: 'TSPL job sent to TSC TE244',
          bytes: tsplBuffer.length,
          printerShare: targetShare,
          detail: result.stdout
        });
      } catch (err) {
        sendJson(req, res, 500, {
          success: false,
          error: err?.message || 'Failed to print TSPL job'
        });
      }
    });
    return;
  }

  sendJson(req, res, 404, { success: false, error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[NPGrand TSC TE244 Print Agent] Listening locally on http://${HOST}:${PORT}`);
  console.log(`[NPGrand TSC TE244 Print Agent] Target Windows Printer Share: ${PRINTER_SHARE}`);
  if (CLOUD_API_URL && CLOUD_AGENT_KEY) {
    console.log(`[NPGrand TSC TE244 Print Agent] Cloud Print Queue enabled (${CLOUD_API_URL}, poll every ${CLOUD_POLL_INTERVAL_MS}ms)`);
    pollCloudPrintQueueOnce();
    setInterval(pollCloudPrintQueueOnce, CLOUD_POLL_INTERVAL_MS);
  } else {
    console.log('[NPGrand TSC TE244 Print Agent] Cloud Print Queue disabled (run with --cloud=URL --key=KEY --save to enable printing from any PC/device).');
  }
});
