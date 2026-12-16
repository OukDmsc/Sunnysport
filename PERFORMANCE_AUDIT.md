# Performance Audit

Audit date: 2026-12-16
Project: Sunny Sport Club
Audit scope: read-only source review for a 1,000-concurrent-user target

## Status

This is a source and architecture audit, not a measured load-test result. The project has not been proven to support 1,000 concurrent users.

## Current Architecture

- Frontend: HTML, CSS, and vanilla JavaScript PWA.
- Hosting: Vercel serverless routes for API and static files.
- API: Node.js ES modules in `server/`, served by `api/index.js` and `server/index.js`.
- Database: PostgreSQL through Supabase using `pg` pools; no Supabase JS client or Supabase Realtime subscription is present in the frontend.
- Authentication: custom sessions stored in PostgreSQL, password hashing with scrypt, and HTTP-only cookies.
- External integrations: Infobip for SMS/OTP and Telegram Bot API for notifications.
- Main domains: products, cart, orders, pitches, bookings, players, teams, team rosters, accounts, membership tiers, and optional local/LLM AI.

## High-Severity Bottlenecks

### Booking race

The pitch slot check and booking insert are separate operations. Two users can pass the same slot check and create overlapping bookings.

Relevant files:

- `server/routes/stadium.js`
- `server/schema.js`

Required direction:

- Add a database transaction with advisory locking or an exclusion constraint.
- Check and insert in the same transaction.
- Add a client-supplied idempotency key if retried writes must be deduplicated.

### Checkout inventory race

Stock is read and then decremented in a transaction, but decrement use does not reserve stock atomically against concurrent checkout or external stock changes. Cancellation status restoration can also be raceable.

Relevant files:

- `server/routes/shop.js`
- `server/schema.js`

Required direction:

- Use conditional `UPDATE products SET stock = stock - qty WHERE stock >= qty` or row locking.
- Make cancellation an atomic status transition.
- Add an idempotency key for checkout.

### Serverless database pool multiplication

The app creates a PostgreSQL pool per serverless instance. With the default pool size of five, many Vercel instances can multiply connection use and exhaust database limits.

Relevant files:

- `server/db.js`
- `server/index.js`
- `vercel.json`

Required direction:

- Use a Supabase transaction or session pooler appropriate for the deployment.
- Set a low per-instance pool limit.
- Add statement and query timeouts.
- Use fewer warm instances or one stable service if necessary.
- Set `PG_POOL_MAX` explicitly in test and production environments.

### Process-local rate limiting

Rate limits are stored in memory. They reset across serverless cold starts and do not coordinate across instances.

Relevant files:

- `server/lib.js`
- `server/index.js`

Required direction:

- Use Redis or a shared platform rate-limiter.
- Apply stricter limits to login, OTP, registration, password reset, checkout, and booking writes.
- Trust proxy-provided client IPs only after validating Vercel proxy configuration.

## Database Findings

### Missing pagination

Several read endpoints return broad collections or fixed server limits:

- Products and categories
- Players
- Teams and team members
- Orders and bookings
- Admin users and activity
- Team roster lists

Required direction:

- Add cursor or keyset pagination.
- Add `limit` and `offset` only for small admin views; keyset pagination is preferred for high-volume feeds.
- Return stable sort keys and a next-cursor contract.

### Missing or incomplete indexes

The schema contains a few indexes, but the source review found important missing paths:

- `orders(user_id, created_at)`
- `bookings(user_id, date, start_hour)`
- `bookings(pitch_id, date, status)`
- `order_items(order_id)`
- `cart_items(user_id)`
- `sessions(token_hash, expires_at)`
- `password_resets(token_hash, expires_at)`
- `otp_codes(phone, purpose, expires_at)`
- `team_members(team_id, user_id)`
- `team_members(user_id)`

Create indexes only after examining actual data size and query plans. Keep migrations non-destructive and additive.

### N+1 and sequential queries

- Order history serializes each order using a separate `order_items` query.
- Admin stats issue several counts and activity queries sequentially.
- Team and member queries include correlated subqueries or multiple follow-up queries.

Required direction:

- Replace N+1 reads with joins or batched `WHERE id = ANY(...)` queries.
- Combine admin dashboard counts into one read or cache the result briefly.

### Duplicate data protection

The following need explicit database protection:

- Overlapping active pitch bookings
- Duplicate team join rows
- Duplicate pending team requests
- Duplicate checkout submissions
- One stock update per checkout/cancellation transition
- OTP code verification race

## Security Findings

### Password recovery token exposure

The recovery token is currently logged. Production logs may grant account-reset access.

Required direction:

- Never log reset tokens, OTP codes, session tokens, passwords, or service credentials.
- Return reset tokens only to a local/test channel.
- Expire and invalidate recovery tokens after use.

### TLS and database credentials

The PostgreSQL pool disables TLS certificate verification with `rejectUnauthorized: false`. Database credentials must remain server-only.

Required direction:

- Enable certificate verification using Supabase-provided CA settings where supported.
- Keep the database, service-role, and Infobip credentials out of frontend code and source control.
- Review Vercel environment scopes.

### OTP verification

OTP checks only a plain SHA-256 code hash and use separate attempts/value updates. Concurrent verification can race.

Required direction:

- Use atomic verification and attempt updates.
- Store one-time codes with expiration and consume-once semantics.
- Consider salted HMAC or an established OTP library.
- Keep all SMS and OTP testing out of production.

### Seeded demo accounts

Blank databases are seeded with known demo credentials.

Required direction:

- Gate demo seeding behind an explicit environment variable.
- Require secret rotation for any privileged demo account.
- Never use demo credentials in production.

### Authorization and RLS

The app relies on API handlers and PostgreSQL, not Supabase JS RLS. No RLS policy set is present in repository migrations.

Required direction:

- Confirm whether direct Supabase REST access is disabled or uses only scoped keys.
- Add RLS if frontend or server code starts using Supabase-authenticated users directly.
- Define least-privilege Dev/Owner/Admin/Staff policies explicitly.

### CSRF and headers

Cookies are HTTP-only and Lax, and writes require JSON. There is no explicit Origin/Referer validation or CSRF token.

Required direction:

- Add Origin validation for state-changing requests.
- Confirm security headers at the Vercel CDN and static routes.
- Add CSP, HSTS, Referrer-Policy, and Permissions-Policy response headers.

### External API failures

Infobip, Telegram, and optional LLM calls can extend request latency. Telegram currently runs in the write request path after a booking or order is committed.

Required direction:

- Move notifications to a queue or background function.
- Keep HTTP timeouts bounded.
- Record failures and retry externally.
- Do not roll back successful data writes because notification delivery failed.

## Frontend Findings

- Route modules are eagerly imported in `public/js/app.js`.
- Several views fetch and re-fetch full collections on mount.
- The home page fetches products, players, teams, and config-related data and slices them in the browser.
- Static assets use a service worker cache-first strategy and cache names are manually bumped.
- Avatars support lazy loading, but route-level image sizing and modern formats can be improved.
- Several submit handlers disable buttons, but no server idempotency key exists.
- Event listeners are mostly page-local, but modal/welcome/AI timers need lifecycle review during repeated navigation.

Required direction:

- Add route-level dynamic imports or a lightweight build step.
- Add API pagination and cache-control headers.
- Cache public read endpoints at CDN/edge level where data permits.
- Debounce search and text input.
- Throttle repeated mutations at the UI and server.
- Add duplicate-submit protection with idempotency keys.
- Compress/lazy-load static images and use responsive image dimensions.

## Realtime and Supabase

No Supabase JS client, Realtime channel, or browser WebSocket subscription was found. Notifications are HTTP API calls. There are no active browser Realtime subscriptions to remove or consolidate.

Supabase is used as the PostgreSQL database location, but direct Supabase Storage/Auth/Realtime features are not implemented in the reviewed source.

## API and Caching Findings

- API responses use `Cache-Control: no-store` for all JSON routes.
- Public health/config/pitch/product/players/teams responses are recomputed and queried on each request.
- Static serving sets `no-cache` in the custom Node handler.
- Telegram and OTP runs increase write latency.
- `/api/admin/stats` performs sequential count queries.
- Session lookup executes one database query on every authenticated API request.

Required direction:

- Use short TTL caches for public catalog/config data.
- Cache and single-query admin dashboard aggregates.
- Consider rotating signed session lookup caches with Redis only for high read volume.
- Add CDN cache headers to immutable static assets.

## Recommended Optimization Sequence

1. Add test and staging database protection.
2. Add database constraints for stock and booking overlap.
3. Add atomic status transitions and checkout idempotency.
4. Add key indexes and pagination.
5. Replace process-local rate limiting with shared storage.
6. Remove reset/OTP secret logging.
7. Move Telegram notification delivery out of synchronous write requests.
8. Add pagination and caching to read endpoints.
9. Optimize frontend request volume and dynamic assets.
10. Run staged k6 tests and publish measured results.

## Load Testing

Prepared k6 scripts are in `k6/`.

Mandatory test rules:

- Run only against local or disposable test databases.
- Never run write-heavy tests against production.
- Set external notification credentials off or point them to mock endpoints.
- Do not send real SMS or OTP.
- Take a database backup or create a disposable database before destructive test setup.

Recommended stages:

- 10 users
- 50 users
- 100 users
- 250 users
- 500 users
- 1,000 users

The scripts use ramping stages and separate read-heavy/write-heavy scenarios.

## Files Modified by This Audit

No existing application source behavior was changed during the audit. Added documentation and test preparation files:

- `PERFORMANCE_AUDIT.md`
- `k6/read-heavy.js`
- `k6/write-heavy.js`
- `k6/README.md`

## Remaining Limitations

- No measured Supabase database capacity or pool metrics are available.
- No Vercel instance or function concurrency metrics are available.
- No RLS policy inventory can be reviewed because no RLS policies are included in the repository.
- No load test has been run.
- No evidence is available for 1,000-user support.
- External provider latency and quotas depend on Infobip and Telegram configuration.
- Realtime/Storage/Auth usage cannot be fully audited because no Supabase JS integration is implemented in the repository.

## Approval Required

Before destructive migrations or production-data changes:

1. Review this report.
2. Approve a migration plan.
3. Confirm database backup and rollback commands.
4. Run migrations only in staging first.
5. Verify existing rows and constraints against the real schema.
