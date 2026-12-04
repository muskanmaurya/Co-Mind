# Co-Mind

Co-Mind is an AI-powered collaborative notes application that supports real-time editing, collaborator invitations via email, and AI-generated summaries. This repo contains a Vite + React frontend and a Node.js + Express backend with Socket.io and MongoDB.

## Project Layout

- `Client/` — React + Vite frontend
- `Server/` — Node.js + Express backend, Socket.io, Mongoose models

## Screenshots

### Signup / Login View
![Signup / Login View](docs/screenshots/signup.png)

### Invite Sent Confirmation
![Invite Sent Confirmation](docs/screenshots/invite-success.png)

### Invite Failed Provider Error
![Invite Failed Provider Error](docs/screenshots/invite-failure.png)

### Note Editor & Realtime Collaboration
![Editor & Collaboration](docs/screenshots/editor-collaboration.png)

### Project Dashboard
![Dashboard](docs/screenshots/dashboard.png)

---

## Quick Start (Local Development)

Prerequisites:
- Node.js 18+ and npm
- MongoDB (Atlas recommended) or a local MongoDB instance
- SMTP account for sending invitation emails

Server

1. Install dependencies and create a `.env` file under `Server/`:

```bash
cd Server
npm install
# create Server/.env and set required variables (see list below)
```

Required environment variables (Server/.env):
- `PORT` (default `8000`)
- `MONGO_URI` — MongoDB connection string
- `JWT_SECRET` — strong secret for signing tokens
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` — Nodemailer SMTP settings
- `EMAIL_FROM` — sender address accepted by your SMTP provider
- `CLIENT_URL` — frontend origin used in invitation links (defaults to localhost in development)
- `GEMINI_API_KEY` — optional for AI features

Start server (choose whichever script your project uses):

```bash
# preferred for dev if available
npm run dev

# or
npm start
```

Client

1. Install dependencies and start the dev server:

```bash
cd Client
npm install
npm run dev
```

Open the app at the Vite URL (usually `http://localhost:5173`).

---

**API examples**

Signup:

```bash
curl -X POST http://localhost:8000/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"name":"Alice","email":"alice@example.com","password":"SecretPass"}'
```

Login:

```bash
curl -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"SecretPass"}'
```

Invite a collaborator (requires a note id and an Authorization header):

```bash
curl -X POST http://localhost:8000/notes/<NOTE_ID>/invite \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"email":"collab@example.com","role":"editor"}'
```

---

**Email delivery**

- Local development can send invitations through Nodemailer SMTP using the settings in `Server/.env`.
- Render Free blocks outbound SMTP on ports 25, 465, and 587. For that host, set `EMAIL_TRANSPORT=gmail-api` and configure `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, and `GMAIL_OAUTH_REFRESH_TOKEN` on the backend. Nodemailer builds the email, and the Gmail API sends it over HTTPS.
- The Gmail API sender must be the Google account authorized by the refresh token (or one of its configured send-as aliases). Create OAuth credentials with the `https://www.googleapis.com/auth/gmail.send` scope; keep all OAuth secrets in the backend host's environment settings.
- If the Google OAuth consent screen remains in Testing, refresh tokens for Gmail scopes can expire after seven days. For ongoing production use, configure the consent screen appropriately and complete any Google verification it requires.
- If using SMTP on a host that allows it, use an SMTP app password/key; do not use your regular Gmail password.
- The current local setup uses localhost URLs. Before deployment, the frontend API/socket URLs and server CORS/invitation origins must be configured for the deployed domains. Do not deploy with localhost URLs.

---

**Troubleshooting**

- "Failed to fetch" on auth calls: confirm the server is running on `http://localhost:8000` and allows your Vite origin (usually `http://localhost:5173`).
- If you see `JWT_SECRET missing` in server logs, set `JWT_SECRET` in `Server/.env`.

**Testing**

- Manual: create two accounts, create a note, invite another address, and verify collaboration via the editor and socket updates.
- Add integration tests for auth and notes endpoints when convenient.

---

**Structure & notes**

- `Server/src/models` — Mongoose models for users, notes, invitations
- `Server/src/controllers` — API controllers
- `Server/src/services` — Nodemailer email service and AI integration
- `Client/src/pages` — Key React pages (Auth, Dashboard, Editor)
- `Client/src/hooks` — Custom hooks (e.g. `useToast`)

---

**Contributing**

1. Fork the repository
2. Create a feature branch
3. Open a pull request with screenshots and a short description

**License**

MIT (add `LICENSE` if you want to publish under this license)

---

If you want, I can also:
- Add `Server/.env.example` and `Client/.env.example` files listing required env vars (without secrets).
- Create a `docs/screenshots/` folder with placeholder images so you can replace them.

Tell me which of those you'd like and I will add them.
