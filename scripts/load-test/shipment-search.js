import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const TOKEN = __ENV.ACCESS_TOKEN || '';
// Default to a single client's request budget. Explicit RATE remains requests per second.
const RATE = Number(__ENV.RATE || 1);
const PERIOD = __ENV.RATE ? '1s' : '1s';
const DURATION = __ENV.DURATION || '2m';

if (!TOKEN) throw new Error('Set ACCESS_TOKEN for authenticated shipment searches');

export const options = {
  scenarios: {
    shipment_search: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: PERIOD,
      duration: DURATION,
      preAllocatedVUs: Math.max(RATE * 2, 20),
      maxVUs: Math.max(RATE * 5, 50),
    },
  },
  thresholds: {
    checks: ['rate==1'],
    dropped_iterations: ['count==0'],
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000', 'p(99)<2000'],
  },
};

export default function () {
  const response = http.get(`${BASE_URL}/api/shipments?page=0&size=20`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });

  check(response, {
    'shipment page contains a list': (r) => {
      try { return Array.isArray(r.json('content')); } catch { return false; }
    },
    'shipment search returns 200': (r) => r.status === 200,
  });
}
