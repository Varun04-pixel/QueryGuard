const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(cors());

const dbConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  multipleStatements: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
};

if (process.env.DB_SSL === 'true') {
  dbConfig.ssl = { rejectUnauthorized: false };
}

const db = mysql.createPool(dbConfig);

db.query('SELECT 1', (err) => {
  if (err) {
    console.error('Database connection failed:', err);
    return;
  }
  console.log('Connected to MySQL database:', process.env.DB_NAME);
});

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'queryguard-backend' });
});

// Local Floci GCP Emulator Audit Logger (redacted - never logs passwords)
async function emitFlociAuditEvent(eventPayload) {
  const endpoint = process.env.FLOCI_ENDPOINT || 'http://localhost:4588';
  const safeRecord = {
    timestamp: new Date().toISOString(),
    service: 'queryguard-backend',
    emulatorMode: process.env.FLOCI_EMULATOR_MODE || 'local-gcp-emulator',
    ...eventPayload,
  };

  try {
    await fetch(`${endpoint}/queryguard/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(safeRecord),
      signal: AbortSignal.timeout(1500),
    });
    console.log('[FLOCI GCP EMULATOR]: Audit event recorded ->', safeRecord);
  } catch (err) {
    console.log('[FLOCI ADAPTER FALLBACK]: Emulator unreachable, logged locally ->', safeRecord);
  }
}

app.post('/api/login', (req, res) => {
  const { username, password, queryGuardEnabled } = req.body;
  const suspiciousInput = /('|--|;| OR | UNION | DROP )/i.test(String(username || ''));

  if (queryGuardEnabled) {
    // SECURE MODE: Parameterized SQL
    const query = 'SELECT id, username, role FROM users WHERE username = ? AND password = ?';
    console.log('[SECURE - QUERYGUARD ENABLED]:', query);

    db.query(query, [username, password], async (err, results) => {
      if (err) {
        await emitFlociAuditEvent({
          queryGuardEnabled: true,
          outcome: 'ERROR',
          suspiciousInput,
        });
        return res.status(500).json({ success: false, message: 'Database error occurred.' });
      }

      if (results.length > 0) {
        await emitFlociAuditEvent({
          queryGuardEnabled: true,
          outcome: 'GRANTED',
          role: results[0].role,
          suspiciousInput,
        });
        return res.json({
          success: true,
          message: 'QueryGuard Active: Authenticated securely!',
          user: results[0],
          mode: 'Secure (Parameterized)',
        });
      }

      await emitFlociAuditEvent({
        queryGuardEnabled: true,
        outcome: 'DENIED',
        suspiciousInput,
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Access Denied.',
      });
    });
  } else {
    // VULNERABLE BASELINE MODE: String Concatenation
    const query = `SELECT id, username, role FROM users WHERE username = '${username}' AND password = '${password}'`;
    console.log('[INSECURE - QUERYGUARD DISABLED]:', query);

    db.query(query, async (err, results) => {
      if (err) {
        await emitFlociAuditEvent({
          queryGuardEnabled: false,
          outcome: 'ERROR',
          suspiciousInput,
        });
        return res.status(500).json({ error: err.message, executedQuery: query });
      }

      if (results.length > 0) {
        await emitFlociAuditEvent({
          queryGuardEnabled: false,
          outcome: 'GRANTED',
          role: results[0].role,
          suspiciousInput,
        });
        return res.json({
          success: true,
          message: 'Vulnerable Mode: Access Granted!',
          user: results[0],
          executedQuery: query,
          mode: 'Vulnerable (String Concatenation)',
        });
      }

      await emitFlociAuditEvent({
        queryGuardEnabled: false,
        outcome: 'DENIED',
        suspiciousInput,
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Access Denied.',
        executedQuery: query,
      });
    });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`QueryGuard backend server running on port ${PORT}`);
});