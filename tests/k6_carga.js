import http from 'k6/http';
import { check, sleep } from 'k6';

http.setResponseCallback(http.expectedStatuses(200, 401, 403));

export const options = {
  stages: [
    { duration: '10s', target: 15 },
    { duration: '20s', target: 30 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://10.77.6.65:8080';

export default function () {
  const resHealth = http.get(`${BASE_URL}/api/v1/health`);
  check(resHealth, {
    'health status 200': (r) => r.status === 200,
    'header X-Nodo-Id presente': (r) => r.headers['X-Nodo-Id'] !== undefined,
  });

  const resRbac = http.get(`${BASE_URL}/api/v1/inscripciones/me`);
  check(resRbac, {
    'rbac rechaza sin token (401/403)': (r) => r.status === 401 || r.status === 403,
  });

  sleep(0.5);
}
