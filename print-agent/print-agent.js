const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

function loadServerEnvFallback() {
  try {
    const envPath = path.resolve(__dirname, '../server/.env');
    if (!fs.existsSync(envPath)) return {};
    const parsed = {};
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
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

const serverEnv = loadServerEnvFallback();
const agentUrlFromEnv = process.env.TSC_LOCAL_AGENT_URL || serverEnv.TSC_LOCAL_AGENT_URL || '';
let parsedAgentPort = 9876;
if (agentUrlFromEnv) {
  try {
    const u = new URL(agentUrlFromEnv);
    if (u.port) parsedAgentPort = parseInt(u.port, 10) || 9876;
  } catch {}
}

const HOST = '127.0.0.1';
const PORT = parseInt(process.env.TSC_AGENT_PORT || String(parsedAgentPort), 10) || 9876;
const PRINTER_SHARE = process.env.TSC_PRINTER_SHARE || serverEnv.TSC_PRINTER_SHARE || '\\\\localhost\\TSC_TE244';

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

function sendRawBytesToWindowsPrinter(buffer, printerShare = PRINTER_SHARE) {
  return new Promise((resolve, reject) => {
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
        ['/d', '/s', '/c', `copy /b "${tmpFile}" "${printerShare}"`],
        { windowsHide: true, timeout: 15000 },
        (execErr, stdout, stderr) => {
          fs.unlink(tmpFile, () => {});
          if (execErr) {
            const msg = String(stderr || stdout || execErr.message || 'Printer spool failed').trim();
            return reject(new Error(msg));
          }
          resolve({ stdout: String(stdout || '').trim() });
        }
      );
    });
  });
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
      port: PORT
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
  console.log(`[NPGrand TSC TE244 Print Agent] Listening on http://${HOST}:${PORT}`);
  console.log(`[NPGrand TSC TE244 Print Agent] Target Windows Printer Share: ${PRINTER_SHARE}`);
});
