# AI We Connect

AI We Connect is a multi-tenant outbound voice operations platform for administrators, BPO workspaces, and calling agents. It combines campaign preparation, AI-assisted conversations, browser-based Quick Dial, live call monitoring, recordings, reporting, and account administration in one Next.js application.

## Core capabilities

- Role-specific portals for administrators, BPO teams, and calling agents
- Manual and scheduled outbound campaigns driven by assigned lead sheets and playbooks
- Telnyx Call Control integration with signed webhooks, recording, transcription, and call-state tracking
- Telnyx WebRTC Quick Dial for direct browser-to-customer calls
- Customer barge-in support that stops agent speech when the customer begins speaking
- Groq-powered conversational reasoning with per-agent credentials and persisted conversation context
- PDF, DOCX, XLSX, CSV, TXT, and Markdown ingestion for scripts and lead data
- BPO plans, usage limits, credit management, two-factor authentication, and email verification
- Live dashboards, call history, recordings, transcripts, outcomes, and downloadable reports
- Cloudinary-backed document, avatar, and recording storage

## Technology

- Next.js 16 App Router and React 19
- TypeScript and Zod
- PostgreSQL with `pg` and Prisma tooling
- Telnyx Call Control, Voice AI, and WebRTC
- Groq inference APIs
- Cloudinary media storage
- Nodemailer with SMTP or Gmail App Password authentication
- Playwright-based authorised web extraction

## Architecture overview

Outbound campaign calls are created by the server through Telnyx Call Control. Telnyx sends signed lifecycle events to `/api/telnyx/webhook`, where the application updates call state, starts recording, manages the configured voice assistant, persists transcripts, and produces post-call notes.

Quick Dial uses a separate Telnyx credential-based SIP connection. The server issues a short-lived browser token; permanent Telnyx credentials remain server-side. Browser recording begins after the customer answers and is stored for authorised download.

Application data, call state, assignments, entitlements, and conversation history are stored in PostgreSQL. Provider secrets are encrypted before storage and decrypted only inside server routes.

## Requirements

- Node.js 20 or later
- npm
- PostgreSQL database
- Telnyx account with a Call Control Application and credential-based SIP connection
- Groq API credentials
- Cloudinary account
- SMTP mailbox or Gmail App Password for transactional email

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and replace every placeholder with the appropriate development credential.

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000).

Database compatibility migrations are applied idempotently by `lib/database.ts` when the application starts.

## Environment configuration

| Area | Variables |
| --- | --- |
| Database | `DATABASE_URL`, `DIRECT_URL` |
| Application security | `AUTH_SECRET`, `CREDENTIAL_ENCRYPTION_KEY` |
| Public URL | `NEXT_PUBLIC_SITE_URL` |
| Telnyx | `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY`, `TELNYX_WEBRTC_CONNECTION_ID`, `TELNYX_OUTBOUND_NUMBER` |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Groq | `GROQ_API_KEY`, `SCRAPER_GROQ_API_KEY`, optionally `SCRAPER_GROQ_MODEL` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`, `EMAIL_FROM_NAME` |
| Gmail alternative | `GMAIL_USER`, `GMAIL_PASSWORD` |
| Public contact links | `NEXT_PUBLIC_BPO_WHATSAPP`, `NEXT_PUBLIC_BPO_INSTAGRAM`, `NEXT_PUBLIC_BPO_MESSENGER` |

See `.env.example` for safe examples. Never commit `.env`, provider keys, mailbox passwords, database credentials, or production exports.

## Telnyx configuration

The Call Control Application webhook must point to:

```text
https://your-domain.example/api/telnyx/webhook
```

Configure the application to deliver the call lifecycle, recording, transcription, speech, and assistant events used by the platform. `TELNYX_PUBLIC_KEY` is required because the webhook rejects unsigned or stale requests.

`TELNYX_WEBRTC_CONNECTION_ID` must identify an active credential-based SIP connection; it is not a Call Control Application ID. `TELNYX_OUTBOUND_NUMBER` must be an owned or verified E.164 number, for example `+14155550123`.

In AI Credentials, assign the required Telnyx and Groq credentials to each calling agent. Telnyx credentials used for campaign calls require a valid Call Control Application ID and outbound number.

The destination country must also be authorized in the Outbound Voice Profile assigned to the relevant Telnyx connection. For UAE destinations, an account administrator must open that profile in Telnyx Mission Control, add `AE` to **Whitelisted Destinations**, and save it. The application does not change this provider permission. If the profile is unavailable or editing is blocked, the Telnyx account owner must complete any requested account verification or ask Telnyx Support to enable international calling. After the provider-side change, re-save the assigned Telnyx credential in AI Credentials to clear a D13/10010 safety block.

Campaign calls use the assigned Call Control Application; Quick Dial uses a separate credential-based SIP connection and its own outbound voice profile. Confirm the profile attached to the connection for the calling feature in use.

## Quality checks

```bash
npm run lint
npm run test:auth
npm run test:extractor
npm run build
```

For a fast TypeScript-only check:

```bash
npx tsc --noEmit
```

## Deployment

The application is designed for Vercel with PostgreSQL and Cloudinary as external services. Add production and preview environment variables through the Vercel project settings, deploy the project, then update the Telnyx webhook URL to the final HTTPS domain.

The browser scraper runs as a separate Railway service. Deploy the **repository root**; Railway auto-detects the root `Dockerfile`, and the checked-in `railway.json` explicitly selects it as well. Do not upload one file or set Railway's root directory to `scraper-service`, because the image also compiles the shared `lib` extractor.

Set `SCRAPER_SERVICE_SECRET` and `SCRAPER_ALLOWED_ORIGINS` (comma-separated localhost and Vercel domains) on Railway. Generate Railway's public domain, then set `SCRAPER_SERVICE_URL` and the identical `SCRAPER_SERVICE_SECRET` in both Vercel and local `.env`. Keep the Railway service at one replica because active jobs and verification handoffs are in memory. See `SCRAPER.md` for the exact variables and authentication behavior.

After deployment, verify registration email delivery, webhook signature validation, one campaign call, one Quick Dial call, recording persistence, and the configured international destination whitelist.

## Security notes

- Provider and database credentials are server-only.
- Browser clients receive short-lived Telnyx tokens, never the Telnyx API key.
- Stored provider credentials are encrypted with `CREDENTIAL_ENCRYPTION_KEY`.
- Authentication cookies are HTTP-only and role-specific.
- Telnyx webhook signatures and timestamps are verified before events are processed.
- Scraping is limited to authorised workflows and must respect the target site's access rules.

## Repository guidance

`AGENTS.md` is generated and maintained by the installed Next.js version. It instructs development agents to consult the matching local Next.js documentation before modifying framework code. Keep this file in the repository; `next dev` may recreate it if removed.
