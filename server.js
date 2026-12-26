const fs = require('node:fs');
const path = require('node:path');
// Load .env before any module reads process.env (dotenv doesn't override existing vars).
require('dotenv').config();
const express = require('express');
const { createTransporter, sendEmail } = require('./src/mailer');

const PORT = process.env.PORT || 3000;

// ---------------------------------------------------------------------------
// Fail fast: required env vars must exist before we accept traffic.
// ---------------------------------------------------------------------------
function assertEnv() {
  const required = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'FROM_EMAIL', 'TO_EMAIL'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in your SMTP credentials.');
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FIELD_LENGTH = 2000;
const MAX_FIELDS = 50;

/**
 * Validates incoming form data.
 * Returns { ok: true, data } or { ok: false, errors: [...] }.
 */
function validateForm(input) {
  const errors = [];
  const data = {};

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: ['Request body must be a JSON object.'] };
  }

  const entries = Object.entries(input);
  if (entries.length === 0) {
    errors.push('No fields were submitted.');
  }
  if (entries.length > MAX_FIELDS) {
    errors.push(`Too many fields (max ${MAX_FIELDS}).`);
  }

  for (const [key, raw] of entries) {
    if (typeof key !== 'string' || key.length === 0 || key.length > 100) {
      errors.push('Invalid field name.');
      continue;
    }
    if (typeof raw !== 'string' || raw.trim() === '') {
      errors.push(`Field "${key}" must be a non-empty string.`);
      continue;
    }
    if (raw.length > MAX_FIELD_LENGTH) {
      errors.push(`Field "${key}" exceeds the maximum length of ${MAX_FIELD_LENGTH} characters.`);
      continue;
    }
    // Basic sanity check on the email field so we don't mail to bogus addresses.
    if (/^email$/i.test(key) && !EMAIL_RE.test(raw.trim())) {
      errors.push(`Field "email" is not a valid email address.`);
      continue;
    }
    data[key] = raw.trim();
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, data };
}

// ---------------------------------------------------------------------------
// Simple in-memory rate limiter (per IP): max 5 submissions / 10 minutes.
// Good enough for a small service; swap for Redis if you scale out.
// ---------------------------------------------------------------------------
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const hits = new Map(); // ip -> { count, resetAt }

function rateLimit(req, res, next) {
  const now = Date.now();
  const entry = hits.get(req.ip);

  if (!entry || now > entry.resetAt) {
    hits.set(req.ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return res.status(429).json({ error: 'Too many submissions. Please try again later.' });
  }

  entry.count += 1;
  next();
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '100kb' }));

// Serve the demo form.
app.use(express.static(path.join(__dirname, 'public')));

const transporter = createTransporter();

app.post('/api/submit', rateLimit, (req, res) => {
  const { ok, data, errors } = validateForm(req.body);
  if (!ok) {
    return res.status(400).json({ error: 'Validation failed.', details: errors });
  }

  sendEmail(transporter, {
    subject: process.env.MAIL_SUBJECT || 'New form submission',
    to: process.env.TO_EMAIL,
    from: process.env.FROM_EMAIL,
  }, data)
    .then(() => {
      console.log(`[${new Date().toISOString()}] Email sent with ${Object.keys(data).length} field(s).`);
      res.status(202).json({ message: 'Form data received. Email is on its way.' });
    })
    .catch((err) => {
      console.error(`[${new Date().toISOString()}] Email send failed:`, err.message);
      res.status(502).json({ error: 'Email could not be sent. Please try again later.' });
    });
});

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// 404 for unknown API routes.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// Central error handler (bad JSON, etc.).
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

if (require.main === module) {
  assertEnv();
  app.listen(PORT, () => {
    console.log(`Email form service listening on http://localhost:${PORT}`);
    console.log(`Demo form:            http://localhost:${PORT}/`);
    console.log(`Submission endpoint:  POST http://localhost:${PORT}/api/submit`);
  });
}

module.exports = app;
