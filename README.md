# Email Form Service

A small Express service that receives data from HTML forms over an HTTP endpoint
and forwards it to an inbox via SMTP email (Nodemailer).

## Features

- `POST /api/submit` — JSON endpoint that accepts any set of string fields
  (name, email, subject, message, …) and emails them as a readable text body.
- Input validation (non-empty strings, length caps, email format check) and
  400 responses with per-field error details.
- Per-IP in-memory rate limiting (5 submissions / 10 min) to slow down abuse.
- Fail-fast boot: the server refuses to start if SMTP config is missing.
- Central JSON error handler (malformed JSON, unknown API routes, 500s).

## Project layout

```
EmailForm/
├── server.js            # Express app, validation, rate limiting, routes
├── src/
│   └── mailer.js        # Nodemailer transporter + email builder
├── .env.example         # Template for configuration
└── package.json
```

## Setup

```bash
npm install
cp .env.example .env     # then edit .env with your real SMTP credentials
npm start                # or: npm run dev (auto-restart on changes)
```

### Configuring `.env`

| Variable        | Description                              | Example                  |
| --------------- | ---------------------------------------- | ------------------------ |
| `PORT`          | HTTP port                                | `3000`                   |
| `SMTP_HOST`     | SMTP server host                         | `smtp.gmail.com`         |
| `SMTP_PORT`     | SMTP port (587 starttls, 465 tls)       | `587`                    |
| `SMTP_SECURE`   | `true` for implicit TLS (port 465)       | `false`                  |
| `SMTP_USER`     | SMTP login (usually your email)          | `you@gmail.com`          |
| `SMTP_PASS`     | SMTP password or app-specific password   | —                        |
| `FROM_EMAIL`    | Sender address shown in the mail         | `you@gmail.com`          |
| `TO_EMAIL`      | Inbox that receives the submissions      | `team@yourcompany.com`   |
| `MAIL_SUBJECT`  | Default email subject line               | `New form submission`    |

Provider notes:
- **Gmail**: use an [App Password](https://myaccount.google.com/apppasswords)
  (requires 2-step verification enabled). Host `smtp.gmail.com`, port 587.
- **Outlook/M365**: `smtp.office365.com`, port 587.
- **Mailgun / SendGrid / SES**: use their SMTP endpoints from the dashboard.

## API

### `POST /api/submit`

Send form fields as a JSON object. All values must be non-empty strings
(max 2000 chars each, max 50 fields). The field named `email` is format-validated.

```bash
curl -X POST http://localhost:3000/api/submit \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "subject": "Feedback",
    "message": "Great service!"
  }'
```

**202 Accepted** — email queued to SMTP:

```json
{ "message": "Form data received. Email is on its way." }
```

**400 Bad Request** — validation failed:

```json
{ "error": "Validation failed.", "details": ["Field \"email\" is not a valid email address."] }
```

**429 Too Many Requests** — rate limit exceeded (5 per IP per 10 min).
**502 Bad Gateway** — the SMTP connection or message failed (timeouts and
refusals included).

### `GET /health`

```json
{ "status": "ok" }
```

### Deploying

Commit and push; the host redeploys. Both endpoints stay JSON-only (no static
page): `/` is a 404 by design.

## Received email format

Each field is rendered as a labeled block, so the mail is readable in any client:

```
New form submission received on 12/25/2026, 4:30:00 PM
==============================================

Name:
Ada Lovelace

Email:
ada@example.com

Message:
Great service!
```

## Deploying as a serverless/app host

`server.js` works on any long-running Node host, and on most serverless
platforms it is started as a normal process (the module-level `app.listen`
runs under `require.main === module`). The project needs no build step and
no files outside the repo, so it should deploy as-is.

Configuration: `.env` is git-ignored and only used for local runs. On a
hosted platform, set the variables from the [Configuring `.env`](#configuring-env)
table in the platform's environment/secret settings instead — do not commit
`.env`.

### SMTP egress

If a submission returns `502 Bad Gateway` or hangs and the console log shows
`connect ... ECONNREFUSED` / `ETIMEDOUT` / `EAI_AGAIN`, the host is not able
to reach the SMTP server on its network. Check:

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` are set correctly (587 STARTTLS
  vs 465 implicit TLS; some hosts block 25 and sometimes 587).
- The platform allows outbound SMTP (often blocked by default). If so, use a
  provider whose SMTP is permitted from the host, or relay through an
  HTTP API instead of SMTP.
- DNS resolution for the host works from the platform (some sandboxes
  allow only allow-listed destinations).

### Timeouts

`src/mailer.js` sets `connectionTimeout`/`greetingTimeout`/`socketTimeout`
(10s/10s/15s) so a blocked SMTP connection fails with a fast `502` instead
of holding the request open until the platform's own timeout.

## Production notes

- Put it behind HTTPS (reverse proxy / platform TLS) — form data travels over the wire.
- The in-memory rate limiter resets on restart and doesn't span multiple instances;
  for multi-node deployments swap it for a Redis-backed limiter.
- Add a honeypot field in the form and drop submissions that fill it, if you see
  spam despite rate limiting.
