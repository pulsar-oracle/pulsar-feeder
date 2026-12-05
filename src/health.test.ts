import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { HealthTracker, startHealthServer } from "./health";
import type { HealthReport } from "./health";

/** A clock the test advances by hand. */
function fakeClock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

test("feeds are healthy during the startup grace window", () => {
  const clock = fakeClock();
  const tracker = new HealthTracker(["XLM_USD"], 180_000, clock.now);
  clock.advance(60_000);
  const report = tracker.report();
  assert.equal(report.status, "ok");
  assert.equal(report.feeds.XLM_USD.lastSuccessAt, null);
});

test("a feed that never succeeds becomes unhealthy after the window", () => {
  const clock = fakeClock();
  const tracker = new HealthTracker(["XLM_USD"], 180_000, clock.now);
  tracker.recordFailure("XLM_USD", "Contract rejected submit");
  clock.advance(180_001);
  const report = tracker.report();
  assert.equal(report.status, "degraded");
  assert.equal(report.feeds.XLM_USD.healthy, false);
  assert.equal(report.feeds.XLM_USD.lastError, "Contract rejected submit");
});

test("a success keeps a feed healthy until it goes stale", () => {
  const clock = fakeClock();
  const tracker = new HealthTracker(["XLM_USD", "BTC_USD"], 180_000, clock.now);
  clock.advance(170_000);
  tracker.recordSuccess("XLM_USD");
  tracker.recordSuccess("BTC_USD");
  clock.advance(100_000); // 270s since start, 100s since success
  assert.equal(tracker.report().status, "ok");

  clock.advance(80_001); // 180.001s since success
  const report = tracker.report();
  assert.equal(report.status, "degraded");
  assert.equal(report.uptimeSeconds, 350);
});

test("a success clears the last error", () => {
  const tracker = new HealthTracker(["XLM_USD"], 180_000);
  tracker.recordFailure("XLM_USD", "boom");
  tracker.recordSuccess("XLM_USD");
  assert.equal(tracker.report().feeds.XLM_USD.lastError, null);
});

test("health server returns 200/503 with the JSON report and 404 elsewhere", async () => {
  const clock = fakeClock();
  const tracker = new HealthTracker(["XLM_USD"], 1_000, clock.now);
  const server = startHealthServer(tracker, 0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    let res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as HealthReport).status, "ok");

    clock.advance(1_001);
    res = await fetch(`${base}/health`);
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as HealthReport).status, "degraded");

    res = await fetch(`${base}/metrics`);
    assert.equal(res.status, 404);
  } finally {
    server.close();
  }
});
