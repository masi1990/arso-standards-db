import http from "k6/http";
import { sleep, check } from "k6";

export const options = {
  vus: 5,
  duration: "30s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<800"],
  },
};

export default function () {
  const base = __ENV.BASE_URL;
  const r1 = http.get(`${base}/api/health`);
  check(r1, { "health 200": (r) => r.status === 200 });

  const r2 = http.get(`${base}/`);
  check(r2, { "home 200": (r) => r.status === 200 });

  sleep(1);
}

