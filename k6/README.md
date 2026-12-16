# K6 Load Test Preparation

These scripts prepare staged read-heavy and write-heavy tests for 10, 50, 100, 250, 500, and 1,000 concurrent virtual users.

They do not run destructive migrations or claim production capacity.

## Prerequisites

1. Create a disposable PostgreSQL/Supabase database or use a dedicated test schema.
2. Set `DATABASE_URL` to the disposable database.
3. Set `AUTO_MIGRATE=1` only for the disposable database.
4. Seed a test fan account and at least one active pitch and product.
5. Remove or unset `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `INFOBIP_API_KEY`, and `INFOBIP_BASE_URL` for notification-free tests.
6. Install k6:

```powershell
winget install k6 --source winget
```

For Grafana Cloud k6, upload the scripts and configure the environment variables in the Grafana k6 runner.

## Read-heavy test

Targets homepage and public/API read endpoints, plus the authenticated profile endpoint.

```powershell
cd "D:\system app sunny sport club\Default Project"
$env:BASE_URL="http://127.0.0.1:3100"
$env:TEST_USERNAME="fan"
$env:TEST_PASSWORD="SunnyFan123!"
k6 run k6/read-heavy.js
```

## Write-heavy test

Targets cart writes, booking writes, and order/checkout writes.

```powershell
cd "D:\system app sunny sport club\Default Project"
$env:BASE_URL="http://127.0.0.1:3100"
$env:TEST_USERNAME="fan"
$env:TEST_PASSWORD="SunnyFan123!"
$env:K6_ALLOW_WRITES="1"
k6 run k6/write-heavy.js
```

The write test blocks URLs that include `vercel.app` or `vercel.com` and requires `K6_ALLOW_WRITES=1`. Use it only against a disposable database.

## Ramp stages

Both scripts ramp through:

- 10 users
- 50 users
- 100 users
- 250 users
- 500 users
- 1,000 users

Monitor:

- `http_req_failed`
- `http_req_duration`
- `read_errors` or `write_errors`
- PostgreSQL active connections
- PostgreSQL CPU and I/O
- Vercel function invocations and duration
- Vercel cold starts
- Infobip/Telegram failures
- Memory and event-loop delay

## Grafana thresholds

Default thresholds are:

- Read error rate below 2%
- Read p95 below 1.5 seconds
- Write error rate below 5%
- Write p95 below 3 seconds

These thresholds are starting targets, not guarantees.

## Notification mock mode

The scripts send `X-K6-Mock-Notifications: 1`, but the server must also be configured with notification credentials absent or a future mock-notification adapter. The test environment should not expose real Telegram or Infobip credentials.

Do not run OTP SMS tests. Use the existing test-mode OTP behavior or a mock SMS provider only.

## Safety rules

- Never point the write script at production.
- Never run real payments or SMS providers.
- Back up or reset the disposable test database after the run.
- Do not run bookings/orders against shared staging data.
- Stop the test if database connections, CPU, or error rates exceed infrastructure limits.
