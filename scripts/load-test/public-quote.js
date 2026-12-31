import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
// Default to a single client's request budget. Explicit RATE remains requests per second.
const RATE = Number(__ENV.RATE || 1);
const PERIOD = __ENV.RATE ? '1s' : '8s';
const DURATION = __ENV.DURATION || '2m';

export const options = {
  scenarios: {
    public_quote: {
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
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500', 'p(99)<3000'],
  },
};

export default function () {
  const response = http.post(
    `${BASE_URL}/api/public/commercial/quotes`,
    JSON.stringify({
      origin: 'Kigali, Rwanda',
      destination: 'Nairobi, Kenya',
      serviceType: 'AIR',
      commodity: 'General cargo',
      chargeableWeightKg: 25,
      volumeCbm: 0.15,
      packages: 2,
      company: 'AAL load test',
      contactName: 'Load Test',
      email: __ENV.TEST_EMAIL || 'loadtest@example.invalid',
      phone: '+250700000000',
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  check(response, {
    'quote request returns 200': (r) => r.status === 200,
    'quote request token returned': (r) => {
      try { return Boolean(r.json('requestToken')); } catch { return false; }
    },
  });
}
