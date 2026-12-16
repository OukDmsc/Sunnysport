import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const writeErrors = new Rate('write_errors');
const writeDuration = new Trend('write_duration', true);
const duplicateResponses = new Counter('duplicate_write_responses');

const baseUrl = (__ENV.BASE_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');

export const options = {
  scenarios: {
    write_heavy: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 10 },
        { duration: '2m', target: 50 },
        { duration: '2m', target: 100 },
        { duration: '2m', target: 250 },
        { duration: '3m', target: 500 },
        { duration: '3m', target: 1000 },
        { duration: '2m', target: 0 }
      ]
    }
  },
  thresholds: {
    write_errors: ['rate<0.05'],
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<3000'],
    write_duration: ['p(95)<2500']
  }
};

function productionGuard() {
  if (/vercel\.(app|com)/i.test(baseUrl)) {
    throw new Error('Write k6 tests must not target Vercel production or preview. Use localhost or a disposable staging host.');
  }
  if (__ENV.K6_ALLOW_WRITES !== '1') {
    throw new Error('Set K6_ALLOW_WRITES=1 only for a disposable test database.');
  }
}

export function setup() {
  productionGuard();
  const username = __ENV.TEST_USERNAME || 'fan';
  const password = __ENV.TEST_PASSWORD || 'SunnyFan123!';
  const login = http.post(`${baseUrl}/api/auth/login`, JSON.stringify({ emailOrUsername: username, password }), {
    headers: { 'Content-Type': 'application/json' },
    timeout: '10s'
  });
  check(login, { 'setup login succeeded': (res) => res.status === 200 });

  const setCookie = login.headers['Set-Cookie'] || login.headers['set-cookie'] || '';
  const cookie = setCookie.split(';')[0];
  const params = { headers: cookie ? { Cookie: cookie } : {}, timeout: '10s' };

  const pitches = http.get(`${baseUrl}/api/pitches`, params);
  const products = http.get(`${baseUrl}/api/products`, params);
  const pitchList = pitches.json('pitches') || [];
  const productList = products.json('products') || [];

  check(pitches, { 'pitch fixture exists': () => pitchList.length > 0 });
  check(products, { 'product fixture exists': () => productList.length > 0 });

  return {
    cookie,
    pitchId: pitchList[0]?.id,
    productId: productList[0]?.id
  };
}

function futureDate() {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}

export default function (data) {
  const headers = {
    'Content-Type': 'application/json',
    'X-K6-Mock-Notifications': '1'
  };
  if (data.cookie) headers.Cookie = data.cookie;

  const action = __ITER % 5;
  let response;

  if (action < 2) {
    response = http.post(`${baseUrl}/api/cart`, JSON.stringify({
      productId: data.productId,
      qty: 1
    }), { headers, timeout: '10s' });
  } else if (action < 4) {
    const hour = 8 + ((__ITER * 3) % 12);
    const idempotencyKey = `k6-book-${__VU}-${__ITER}`;
    response = http.post(`${baseUrl}/api/bookings`, JSON.stringify({
      pitchId: data.pitchId,
      date: futureDate(),
      startHour: hour,
      hours: 1,
      note: 'k6 write-heavy test; disposable database only'
    }), {
      headers: { ...headers, 'Idempotency-Key': idempotencyKey },
      timeout: '10s'
    });
  } else {
    const idempotencyKey = `k6-order-${__VU}-${__ITER}`;
    response = http.post(`${baseUrl}/api/orders`, JSON.stringify({
      contactName: 'k6 Load Test',
      contactPhone: '+8562099999999',
      address: 'Disposable test address',
      note: 'k6 write-heavy test; disposable database only'
    }), {
      headers: { ...headers, 'Idempotency-Key': idempotencyKey },
      timeout: '10s'
    });
  }

  const ok = response.status >= 200 && response.status < 300;
  check(response, { 'write returned successfully': () => ok });
  writeErrors.add(!ok);
  writeDuration.add(response.timings.duration);
  if (response.status === 409 || response.status === 429) duplicateResponses.add(1);

  sleep(0.5);
}
