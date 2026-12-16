import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const readErrors = new Rate('read_errors');
const apiDuration = new Trend('api_duration', true);

const baseUrl = (__ENV.BASE_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');

export const options = {
  scenarios: {
    read_heavy: {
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
    read_errors: ['rate<0.02'],
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500'],
    api_duration: ['p(95)<1000']
  }
};

function productionGuard() {
  if (/vercel\.(app|com)/i.test(baseUrl)) {
    throw new Error('Read k6 tests must not target Vercel production. Use localhost or a disposable staging host.');
  }
}

export function setup() {
  productionGuard();
  const username = __ENV.TEST_USERNAME || 'fan';
  const password = __ENV.TEST_PASSWORD || 'SunnyFan123!';
  const response = http.post(`${baseUrl}/api/auth/login`, JSON.stringify({ emailOrUsername: username, password }), {
    headers: { 'Content-Type': 'application/json' },
    timeout: '10s'
  });
  check(response, { 'setup login succeeded': (res) => res.status === 200 });

  const setCookie = response.headers['Set-Cookie'] || response.headers['set-cookie'] || '';
  const cookie = setCookie.split(';')[0];
  return { cookie };
}

export default function (data) {
  const params = {
    headers: data.cookie ? { Cookie: data.cookie } : {},
    timeout: '10s'
  };

  const requests = {
    homepage: ['GET', `${baseUrl}/`, null],
    config: ['GET', `${baseUrl}/api/config`, null],
    pitches: ['GET', `${baseUrl}/api/pitches`, null],
    products: ['GET', `${baseUrl}/api/products`, null],
    players: ['GET', `${baseUrl}/api/players`, null],
    teams: ['GET', `${baseUrl}/api/teams`, null],
    profile: ['GET', `${baseUrl}/api/auth/me`, null]
  };

  for (const [name, [method, url]] of Object.entries(requests)) {
    const response = method === 'GET' ? http.get(url, params) : null;
    const ok = response.status >= 200 && response.status < 400;
    check(response, { [`${name} returned successfully`]: () => ok });
    readErrors.add(!ok);
    apiDuration.add(response.timings.duration, { endpoint: name });
  }

  sleep(1);
}
