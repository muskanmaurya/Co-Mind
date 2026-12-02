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
- (Optional) SMTP account for sending invitation emails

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
- `CLIENT_ORIGINS` — comma-separated frontend origins (e.g. `http://localhost:5173`)
- `CLIENT_URL` — canonical frontend URL for email invitations (optional if one public `CLIENT_ORIGINS` entry is configured)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` — Nodemailer SMTP settings for invites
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

2. Configure client environment:
- `VITE_BACKEND_API` — backend origin (local development defaults to `http://localhost:8000`; set the deployed HTTPS backend URL in the frontend host's build environment)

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

**Production URL configuration**

- Set `VITE_BACKEND_API` in the frontend host to the deployed backend HTTPS origin. Socket.IO uses the same backend URL.
- Set `CLIENT_URL` and `CLIENT_ORIGINS` in the backend host to the deployed frontend HTTPS origin.
- Shared-note links use the current frontend origin. Invitation emails use `CLIENT_URL`.
- Nodemailer SMTP works when the backend host allows SMTP egress. Render Free blocks ports 25, 465, and 587; Gmail uses 465 or 587, so use a backend host/plan that permits SMTP.
- Keep environment files and credentials out of source control; use hosting-provider environment settings for production.

---

**Troubleshooting**

- "Failed to fetch" on auth calls: confirm the server is running on the expected port, `VITE_BACKEND_API` is correct, and `CLIENT_ORIGINS` contains your frontend origin.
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
