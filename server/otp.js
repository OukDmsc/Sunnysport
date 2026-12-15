import { createHash, randomInt } from 'node:crypto';
import { get, run } from './db.js';
import { ApiError, rateLimit } from './lib.js';

const TTL_MINUTES = 5;
const MAX_ATTEMPTS = 5;

export function normalizePhone(value) {
  let raw = String(value ?? '').replace(/[\s().-]/g, '');
  if (raw.startsWith('00')) raw = `+${raw.slice(2)}`;
  if (!/^\+[1-9]\d{7,14}$/.test(raw)) {
    throw new ApiError(400, 'Enter a phone number in international format, for example +8562012345678.');
  }
  return raw;
}

const hashCode = (phone, purpose, code) =>
  createHash('sha256').update(`${phone}:${purpose}:${code}`).digest('hex');

async function sendSms(phone, message) {
  const base = process.env.INFOBIP_BASE_URL;
  const key = process.env.INFOBIP_API_KEY;
  if (!base || !key) return false;
  const sender = process.env.INFOBIP_SENDER || 'SunnyClub';
  const url = `https://${base.replace(/^https?:\/\//, '').replace(/\/+$/, '')}/sms/2/text/advanced`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `App ${key}` },
    body: JSON.stringify({
      messages: [{ destinations: [{ to: phone }], from: sender, text: message }]
    }),
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) {
    console.error('[infobip]', res.status, (await res.text()).slice(0, 300));
    throw new ApiError(502, 'Could not send the SMS. Please try again.');
  }
  return true;
}

export async function requestOtp({ phone, purpose, userId = null }) {
  const p = normalizePhone(phone);
  rateLimit(`otp:${p}`, 5, 10 * 60_000);
  const code = String(randomInt(100000, 1000000));
  const now = new Date().toISOString();
  await run('DELETE FROM otp_codes WHERE phone = ? AND purpose = ? AND used_at IS NULL', p, purpose);
  await run(`INSERT INTO otp_codes (phone,purpose,code_hash,user_id,expires_at,created_at)
    VALUES (?,?,?,?,?,?)`, p, purpose, hashCode(p, purpose, code), userId,
  new Date(Date.now() + TTL_MINUTES * 60_000).toISOString(), now);

  const sent = await sendSms(p, `Sunny Sport Club: your code is ${code}. It expires in ${TTL_MINUTES} minutes.`);
  const testMode = !sent && (process.env.NODE_ENV !== 'production' || process.env.OTP_TEST_MODE === '1');
  const devCode = testMode ? code : null;
  if (devCode) console.log(`[OTP] ${p} (${purpose}): ${devCode}`);
  return {
    message: sent
      ? 'A code has been sent to your phone.'
      : testMode
        ? 'SMS is not configured - use the test code shown below.'
        : 'SMS is not configured. Please contact the club.',
    ...(devCode ? { devCode, testMode: true } : {})
  };
}

export async function verifyOtp({ phone, purpose, code }) {
  const p = normalizePhone(phone);
  const value = String(code ?? '').trim();
  if (!/^\d{6}$/.test(value)) throw new ApiError(400, 'Enter the 6-digit code.');
  const row = await get(`SELECT * FROM otp_codes
    WHERE phone = ? AND purpose = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1`, p, purpose);
  if (!row) throw new ApiError(400, 'Request a new code first.');
  if (row.attempts >= MAX_ATTEMPTS) throw new ApiError(429, 'Too many attempts. Request a new code.');
  if (row.expires_at < new Date().toISOString()) throw new ApiError(400, 'This code has expired. Request a new one.');
  if (row.code_hash !== hashCode(p, purpose, value)) {
    await run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', row.id);
    throw new ApiError(400, 'Incorrect code.');
  }
  await run('UPDATE otp_codes SET used_at = ? WHERE id = ?', new Date().toISOString(), row.id);
  return { phone: p, userId: row.user_id };
}
