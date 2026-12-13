import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '15s', target: 10 },
    { duration: '30s', target: 25 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000/api/v1';

export default function () {
  const health = http.get(`${BASE_URL}/health`);
  check(health, { 'health status 200': (r) => r.status === 200 });

  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      identifier: 'principal@vidyabharati.edu.in',
      password: __ENV.DEMO_USER_PASSWORD || 'EduOps@2026!',
      institutionCode: 'vidyabharati',
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(loginRes, { 'login status 201': (r) => r.status === 201 });

  const token = loginRes.json('data.accessToken');
  if (token) {
    const dash = http.get(`${BASE_URL}/dashboards/principal`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    check(dash, { 'principal dashboard 200': (r) => r.status === 200 });
  }
  sleep(1);
}
