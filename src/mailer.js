const nodemailer = require('nodemailer');

/**
 * Builds the SMTP transporter once from environment variables.
 * Create the transporter after env validation so we fail fast on boot.
 */
function createTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: String(SMTP_SECURE).toLowerCase() === 'true', // true for port 465, false for 587
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
    // Fail fast on hosts that block outbound SMTP instead of hanging the request.
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  return transporter;
}

/**
 * Sends a plain-text email with the form fields as "Key: value" lines.
 * @param {ReturnType<typeof createTransporter>} transporter
 * @param {{ subject?: string; to?: string; from?: string }} options
 * @param {Record<string, string | string[] | undefined | null>} fields
 * @returns {Promise<import('nodemailer').SentMessageInfo>}
 */
async function sendEmail(transporter, options, fields) {
  const { subject, to, from } = options;

  // Filter out empty values, stringify arrays, and build readable lines.
  const lines = Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    .map(([key, value]) => {
      const label = key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      const text = Array.isArray(value) ? value.join(', ') : String(value);
      return `${label}:\n${text}\n`;
    });

  const text = `New form submission received on ${new Date().toLocaleString()}\n${'='.repeat(46)}\n\n${lines.join('\n')}`;

  return transporter.sendMail({
    from,
    to,
    subject,
    text,
  });
}

module.exports = { createTransporter, sendEmail };
