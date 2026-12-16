# ☀ Sunny Sport Club

A complete club platform for **Sunny Sport Club**: a mobile-ready web app with a shop, stadium booking, member accounts, player profiles, teams with coaches and leaders, staff roles, social links and a small AI helper.

The interface is available in **English** and **ខ្មែរ (Khmer)**. Data lives in **Supabase PostgreSQL**, the app deploys to **Vercel**, and **Infobip** sends OTP SMS codes.

---

## Features

| Area | What you get |
| --- | --- |
| **Accounts** | Register, sign in, sign out, editable profile with photo upload, bio and favourite club |
| **Membership** | Bronze 5%, Silver 10%, Gold 15%, Diamond 20% discounts on shop orders and pitch bookings |
| **Account recovery** | Email recovery link, phone OTP recovery, password change |
| **Phone OTP** | Verify a phone in your profile, sign in with a code, recover a password with a code |
| **Shop** | Product catalogue, search/categories, cart, checkout, order history |
| **Stadium** | Sunny Stadium 9v9 only, hourly availability, 1-4 hour bookings, cancellation, my bookings |
| **Players** | Player profiles maintained by club staff |
| **Teams** | Create/join/leave teams, team leader, coach, member roles, leadership transfer |
| **Team rosters** | Coach/player profiles with roles, jersey numbers, photos and manager-only contact details |
| **Team requests** | Members request a team; owner/admin/staff approve it and the requester becomes leader |
| **Court rates** | Weekdays $10 (8:00 AM-5:00 PM) / $15 (5:00 PM-9:00 PM); weekends $15 / $20 |
| **Branding** | Club crest logo, logo-based colours, and a per-user accent colour picker |
| **Roles** | `user` → `staff` → `admin` → `owner` with a full admin panel |
| **Admin panel** | Overview stats, products, pitches, bookings, orders, players, member accounts |
| **Social** | Facebook, TikTok and Telegram links on every profile + share links in the footer |
| **AI helper** | "Sunny AI" floating assistant (local answers, optional LLM), replies in Khmer when the UI is Khmer |
| **Languages** | English + Khmer switcher, saved on the device |
| **Mobile** | Responsive phone layout, bottom navigation, PWA manifest, service worker, iOS/Android icons |

---

## Requirements

- **Node.js 22.5+** (tested on Node 26)
- A **Supabase** project (PostgreSQL connection string)
- Optional: Infobip account for real SMS, OpenAI-compatible key for LLM answers

## Quick start

```bash
npm install
copy .env.example .env.local   # Windows (cp on macOS/Linux)
# edit .env.local and set DATABASE_URL
npm start
```

Open **http://localhost:3000**.

The database schema is created automatically on the first request, and demo content is seeded when there are no users yet. Set `AUTO_MIGRATE=0` after the first deploy to skip the schema check.

```bash
npm run dev   # restart automatically while editing
npm test      # run the API test suite against TEST_DATABASE_URL
```

> `npm test` **resets the public schema of `TEST_DATABASE_URL`**. Always point it at a separate database (the project uses `sunny_test`), never at production.

For an existing deployment with `AUTO_MIGRATE=0`, apply
`supabase/migrations/20261215000000_team_roster_members.sql` once to add the
team roster table and `supabase/migrations/20261215000001_sunny_stadium_9v9.sql`
once to add Sunny Stadium 9v9 and retire the other pitches. Apply
`supabase/migrations/20261216000000_membership_discounts.sql` to add membership
tiers and saved discount totals. Startup applies the same pitch update when it
is missing.

---

## Demo accounts

| Role | Login | Password |
| --- | --- | --- |
| Owner | `owner` / `owner@sunny.club` | `SunnyOwner123!` |
| Admin | `admin` / `admin@sunny.club` | `SunnyAdmin123!` |
| Staff | `staff` / `staff@sunny.club` | `SunnyStaff123!` |
| Member | `fan` / `fan@sunny.club` | `SunnyFan123!` |

> **Change these passwords before using the app for real.** Sign in as the owner and open **Profile → Security**. Roles can be changed in **Admin panel → Users**.

---

## Languages (English / Khmer)

- Use the **EN / ខ្មែរ** button in the header. The choice is saved in the browser.
- You can also open the app with `?lang=km`, or let it follow the phone's Khmer setting.
- All interface text lives in `public/js/i18n.js` (English phrase → Khmer translation). Missing entries fall back to English.
- Club content (product names, player names, teams, comments, bios) stays in the language you typed. You can enter Khmer from the admin panel.
- Sunny AI answers in Khmer when the interface is Khmer.
- To add a language: extend `SUPPORTED` in `i18n.js`, add a dictionary, and extend the header switcher.

---

## Phone OTP (Infobip)

1. Sign in, open **Profile → Phone & OTP**, enter a number in international format (for example `+8562012345678`) and verify the code.
2. You can then use **Sign in with phone** on the login page, or **Recover with phone** on the forgot-password page (choose a new password with the code).

SMS is sent through the Infobip SMS API (`/sms/2/text/advanced`). Configure:

```env
INFOBIP_BASE_URL=xxxxx.api.infobip.com
INFOBIP_API_KEY=...
INFOBIP_SENDER=SunnyClub
```

Without these values, a **test code** is shown on screen and printed in the server console when `NODE_ENV` is not `production`. Codes expire after 5 minutes, allow 5 attempts, and are stored hashed.

## Operations dashboard and Telegram alerts

Staff, admins and the owner can use **Profile → Admin panel** to review recent activity and manage shop orders, pitch bookings and other club operations. Booking times are displayed in AM/PM format.

Standard accounts without an assigned tier receive no discount. Members see all four tiers on their profile: Bronze (Basic Member, 5%), Silver (Standard Member, 10%), Gold (Premium Member, 15%) and Diamond (VIP Member, 20%). Admins and the owner can assign or remove a tier for another account in **Admin panel → Users**; users cannot assign a tier to themselves. The server applies the discount to shop orders and pitch bookings and saves the discount on each transaction.

To notify a staff Telegram group about new orders, new bookings and status changes, create a bot with Telegram's BotFather, add it to the staff group, and configure these server-side environment variables. The club bot is [@sunnysport_bot](https://t.me/sunnysport_bot):

```env
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
```

Keep the bot token private. The dashboard's **Alerts** tab shows whether delivery is configured and can send a test alert. Telegram outages do not prevent orders or bookings from being saved.

---

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATABASE_URL` | - | **Required.** Supabase Postgres connection string |
| `TEST_DATABASE_URL` | - | Test-only database used by `npm test` |
| `CURRENCY` | `USD` | Shop currency (`LAK`, `THB`, `USD`, …) |
| `COOKIE_SECURE` | - | Set `1` behind HTTPS (Vercel is detected automatically) |
| `AUTO_MIGRATE` | `1` | Set `0` to skip the schema check |
| `PG_POOL_MAX` | `5` (`1` on Vercel) | Postgres pool size |
| `INFOBIP_BASE_URL` / `INFOBIP_API_KEY` / `INFOBIP_SENDER` | - | Real OTP SMS |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | - | Optional staff-group alerts for orders and pitch bookings |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` | - | Optional LLM for Sunny AI |

Example (PowerShell):

```powershell
$env:CURRENCY = "LAK"; npm start
```

---

## Deployment

- **GitHub:** `https://github.com/OukDmsc/Sunnysport` (the app is on branch `sunny-club-app`).
- **Vercel:** project `sunnysportclub` in team `sunny-sport-club`. `vercel deploy` creates a preview; `vercel deploy --prod` promotes it.
- **Supabase:** the app uses the "Sunny sport Club" project. The connection string is stored in `.env.local` locally and in the Vercel Preview environment - never committed.
- `vercel.json` serves `public/` as static files and routes `/api/*` to the Node function in `api/index.js`.

For a new environment:

```bash
vercel link
vercel env add DATABASE_URL preview
vercel env add AUTO_MIGRATE preview   # value 0 after the schema exists
vercel deploy
```

---

## Project structure

```
sunny-sport-club/
├─ api/index.js              # Vercel serverless entry
├─ vercel.json               # static + API routing
├─ server/
│  ├─ index.js               # HTTP server, routing, static files
│  ├─ db.js                  # pg pool, query helpers, transactions
│  ├─ schema.js              # PostgreSQL schema
│  ├─ seed.js                # demo content
│  ├─ otp.js                 # OTP codes + Infobip SMS
│  ├─ lib.js                 # validation, auth guards, sessions, rate limits
│  ├─ security.js            # scrypt hashing, tokens
│  └─ routes/                # auth, shop, stadium, community, admin, ai
├─ public/
│  ├─ index.html, manifest.webmanifest, sw.js
│  ├─ css/styles.css
│  ├─ icons/
│  └─ js/                    # i18n, core, app, otp, shop, stadium, community, profile, admin, ai
├─ test/api.test.js          # API tests (run against TEST_DATABASE_URL)
└─ .env.example
```

## Club contact & social

- **Telegram:** [@sao_makara168](https://t.me/sao_makara168) · [@Oukdomm7](https://t.me/Oukdomm7) · 016 212 268 · 096 685 3140
- **Facebook:** [Page 1](https://www.facebook.com/share/1AE11dg8JP/) · [Page 2](https://www.facebook.com/share/1CWx9UajFf/) · [Page 3](https://www.facebook.com/share/1FjDYJYyW9/)
- **TikTok:** [@sunnysportclub](https://www.tiktok.com/@sunnysportclub)

## Roles

- **user** - shop, book pitches, browse player profiles, request/join teams.
- **staff** - everything a user can do, plus manage products, pitches, bookings, orders and players; create teams and review team requests.
- **admin** - staff powers, plus view members and block accounts (below their role).
- **owner** - everything, including changing roles. The owner account cannot be blocked.

## Security notes

- Passwords are hashed with **scrypt** and a random salt.
- Sessions are random 256-bit tokens; only a SHA-256 hash is stored in the database.
- OTP codes are hashed, expire after 5 minutes and are attempt-limited.
- All actions are authorised on the server; inputs are validated and SQL is parameterised.
- Rate limits protect login, registration, recovery, OTP and AI endpoints.
- State-changing requests must be JSON, and cookies are `SameSite=Lax`.
- Secrets live in `.env.local` (gitignored) and in the Vercel dashboard. Use HTTPS in production.

---

Made for Sunny Sport Club. Play. Cheer. Belong. ☀
