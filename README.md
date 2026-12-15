# ☀ Sunny Sport Club

A complete club platform for **Sunny Sport Club**: a mobile-ready web app with a shop, stadium booking, member accounts, player reactions and comments, teams with coaches and leaders, staff roles, social links and a small AI helper.

The interface is available in **English** and **ខ្មែរ (Khmer)**.

Built with **zero external dependencies**: Node.js + `node:sqlite` on the server and a hand-written vanilla JavaScript SPA (installable PWA) on the client.

---

## Features

| Area | What you get |
| --- | --- |
| **Accounts** | Register, sign in, sign out, profile page, avatar, bio, favourite club |
| **Account recovery** | Forgot-password token, reset link, password change while signed in |
| **Shop** | Product catalogue, search/categories, cart, checkout, order history |
| **Stadium** | Pitches, hourly availability, 1-4 hour bookings, cancellation, my bookings |
| **Players** | Player profiles, 5 reaction types, comments, delete own comments |
| **Teams** | Create/join/leave teams, team leader, coach, member roles, leadership transfer |
| **Roles** | `user` → `staff` → `admin` → `owner` with a full admin panel |
| **Admin panel** | Overview stats, products, pitches, bookings, orders, players, member accounts |
| **Social** | Facebook, TikTok and Telegram links on every profile + share links in the footer |
| **AI helper** | "Sunny AI" floating assistant (local answers, optional LLM), replies in Khmer when the UI is Khmer |
| **Languages** | English + Khmer UI switcher, saved on the device |
| **Mobile** | Responsive phone layout, bottom navigation, PWA manifest, service worker, iOS/Android icons |

---

## Requirements

- **Node.js 22.5+** (uses the built-in `node:sqlite` module). Tested on Node 26.
- No database server, no npm packages, no build step.

## Quick start

```bash
npm start
```

Then open **http://localhost:3000**.

To open it on a phone connected to the same Wi-Fi, use the network address printed in the terminal, for example `http://192.168.1.6:3000`.

```bash
npm run dev   # restart automatically while editing
npm test      # run the API test suite
```

The database is created automatically at `data/sunny.db` with demo content. Delete that file to reseed from scratch.

---

## Demo accounts

| Role | Login | Password |
| --- | --- | --- |
| Owner | `owner` / `owner@sunny.club` | `SunnyOwner123!` |
| Admin | `admin` / `admin@sunny.club` | `SunnyAdmin123!` |
| Staff | `staff` / `staff@sunny.club` | `SunnyStaff123!` |
| Member | `fan` / `fan@sunny.club` | `SunnyFan123!` |

> **Change these passwords before using the app for real.** Sign in as the owner and open **Profile → Security**. You can change roles from **Admin panel → Users**.

---

## Languages (English / Khmer)

- Use the **EN / ខ្មែរ** button in the header to switch. The choice is saved in the browser.
- You can also open the app with `?lang=km` (for example `http://localhost:3000/?lang=km`) or let it follow the phone's Khmer setting.
- All interface text is in `public/js/i18n.js` (English phrase → Khmer translation). Missing entries fall back to English.
- **Content you enter** - product names, player names, team names, comments, bios - stays in the language you typed. You can write them in Khmer from the admin panel.
- Sunny AI answers in Khmer when the interface is Khmer (the optional LLM is also instructed to answer in Khmer).
- To add another language: add its code to `SUPPORTED` in `i18n.js`, add a dictionary, and extend the header switcher.

---

## Install on a phone (iOS / Android)

The app is a PWA, so no app store is needed:

- **Android (Chrome):** open the site → menu → *Install app* / *Add to Home screen*.
- **iPhone (Safari):** open the site → Share → *Add to Home Screen*.
- The layout adapts with a bottom tab bar, large tap targets and safe-area padding.

> Service workers and installation require **HTTPS** on real devices (localhost is exempt). On a LAN the app still works in the phone browser; use HTTPS (for example a reverse proxy) for full offline/install support.

---

## Configuration

All settings are environment variables - no config file needed.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data/sunny.db` | SQLite database location (`:memory:` supported) |
| `CURRENCY` | `USD` | Display currency for the shop (`LAK`, `THB`, `USD`, …) |
| `NODE_ENV` | - | Set `production` to hide recovery tokens from API responses |
| `COOKIE_SECURE` | - | Set `1` when serving over HTTPS |
| `OPENAI_API_KEY` | - | Enables the optional LLM-backed AI helper |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Any OpenAI-compatible endpoint |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model used by Sunny AI |

Example (PowerShell):

```powershell
$env:PORT = "8080"; $env:CURRENCY = "LAK"; npm start
```

### AI helper

Sunny AI works out of the box with local, rule-based answers about booking, the shop, teams, accounts and social links - in English or Khmer. If `OPENAI_API_KEY` is set, it answers through an OpenAI-compatible chat API instead, with club facts injected into the system prompt. If the LLM call fails it silently falls back to local answers.

### Social connections

Profile social links (Facebook, TikTok, Telegram) are stored and shown on member profiles, with quick links to the platforms. True **OAuth sign-in** ("Continue with Facebook/TikTok") requires developer apps and credentials from each platform; the profile fields and UI are ready for that integration. Telegram login can likewise be added with a bot token.

### Password recovery

- In development, the recovery link is shown on screen after submitting the form and printed in the server console. It expires after 30 minutes and can be used once.
- In production (`NODE_ENV=production`), the token is **not** returned by the API. Connect an email provider in `server/routes/auth.js` to email the link.
- All sessions for the account are revoked when the password is reset or changed.

---

## Project structure

```
sunny-sport-club/
├─ package.json
├─ README.md
├─ data/                     # SQLite database (created at runtime, gitignored)
├─ server/
│  ├─ index.js               # HTTP server, routing, static files
│  ├─ db.js                  # schema, indexes, demo seed
│  ├─ lib.js                 # validation, auth guards, sessions, rate limits
│  ├─ security.js            # scrypt password hashing, tokens
│  └─ routes/
│     ├─ index.js            # route registry + /api/config
│     ├─ auth.js             # accounts, recovery, profiles
│     ├─ shop.js             # products, cart, orders
│     ├─ stadium.js          # pitches, slots, bookings
│     ├─ community.js        # players, reactions, comments, teams
│     ├─ admin.js            # stats, member management
│     └─ ai.js               # Sunny AI (English + Khmer, optional LLM)
├─ public/
│  ├─ index.html
│  ├─ manifest.webmanifest
│  ├─ sw.js
│  ├─ css/styles.css
│  ├─ icons/                 # SVG + generated PNG icons
│  └─ js/
│     ├─ i18n.js             # English ↔ Khmer dictionary and language state
│     ├─ core.js             # API client, DOM helpers, UI kit
│     ├─ app.js              # router, header/nav, home, auth screens
│     ├─ shop.js
│     ├─ stadium.js
│     ├─ community.js
│     ├─ profile.js
│     ├─ admin.js
│     └─ ai.js
└─ test/
   └─ api.test.js            # end-to-end API tests
```

---

## API overview

All endpoints are under `/api`. Sessions use an `HttpOnly`, `SameSite=Lax` cookie.

| Group | Endpoints |
| --- | --- |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/change-password`, `GET /auth/me` |
| Profile | `PATCH /me`, `GET /users/:id` |
| Shop | `GET/POST /products`, `GET/PATCH/DELETE /products/:id`, `GET/POST /cart`, `PATCH/DELETE /cart/:productId`, `GET/POST /orders`, `GET/PATCH /orders/:id` |
| Stadium | `GET/POST /pitches`, `PATCH/DELETE /pitches/:id`, `GET /pitches/:id/slots?date=YYYY-MM-DD`, `GET/POST /bookings`, `PATCH /bookings/:id` |
| Community | `GET/POST /players`, `GET/PATCH/DELETE /players/:id`, `POST /players/:id/reactions`, `GET/POST /players/:id/comments`, `DELETE /comments/:id` |
| Teams | `GET/POST /teams`, `GET/PATCH/DELETE /teams/:id`, `POST /teams/:id/join`, `POST /teams/:id/leave`, `PATCH/DELETE /teams/:id/members/:userId` |
| Admin | `GET /admin/stats`, `GET /admin/users`, `PATCH /admin/users/:id` |
| AI | `POST /ai/chat` (`{ message, lang }`) |

## Roles

- **user** - shop, book pitches, react, comment, create/join teams.
- **staff** - everything a user can do, plus manage products, pitches, bookings, orders and players.
- **admin** - staff powers, plus view members and block accounts (below their role).
- **owner** - everything, including changing roles. The owner account cannot be blocked.

## Security notes

- Passwords are hashed with **scrypt** and a random salt.
- Sessions are random 256-bit tokens; only a SHA-256 hash is stored in the database.
- Cart/checkout, bookings and team actions are authorised on the server, not just hidden in the UI.
- Inputs are validated and SQL is parameterised.
- Rate limits protect login, registration, recovery and AI endpoints.
- State-changing requests must be JSON, and cookies are `SameSite=Lax`, which blocks classic form-based CSRF.
- For production: use HTTPS, set `COOKIE_SECURE=1` and `NODE_ENV=production`, change demo passwords, and back up `data/sunny.db` regularly.

---

Made for Sunny Sport Club. Play. Cheer. Belong. ☀
