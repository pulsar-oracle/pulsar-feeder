import { test } from "node:test";
import assert from "node:assert/strict";
import { MedianAdapter, maxDeviationBps, medianOf } from "./median";
import type { FeedAdapter } from "./index";

const ok = (value: bigint): FeedAdapter => ({
  feedId: "XLM_USD",
  fetchValue: async () => value,
});
const failing = (message: string): FeedAdapter => ({
  feedId: "XLM_USD",
  fetchValue: async () => {
    throw new Error(message);
  },
});
const silent = { onSourceError: () => {}, onDeviation: () => {} };

test("medianOf handles odd and even counts", () => {
  assert.equal(medianOf([3n, 1n, 2n]), 2n);
  assert.equal(medianOf([4n, 1n, 3n, 2n]), 2n); // (2 + 3) / 2, rounded down
  assert.equal(medianOf([100n]), 100n);
  assert.throws(() => medianOf([]));
});

test("medianOf sorts bigints numerically, not lexically", () => {
  assert.equal(medianOf([9n, 10n, 100n]), 10n);
});

test("maxDeviationBps measures the furthest value from the median", () => {
  assert.equal(maxDeviationBps([100n, 100n], 100n), 0);
  assert.equal(maxDeviationBps([98n, 100n, 103n], 100n), 300); // 3%
  assert.equal(maxDeviationBps([-110n, -100n], -100n), 1000); // works for negatives
  assert.equal(maxDeviationBps([0n, 5n], 0n), 0); // undefined for a zero median
});

test("MedianAdapter returns the median across sources", async () => {
  const adapter = new MedianAdapter("XLM_USD", [ok(105n), ok(100n), ok(200n)], silent);
  assert.equal(await adapter.fetchValue(), 105n);
});

test("MedianAdapter ignores failed sources and reports them", async () => {
  const reported: string[] = [];
  const adapter = new MedianAdapter(
    "XLM_USD",
    [failing("Binance request failed: 451"), ok(120n)],
    { ...silent, onSourceError: (err) => reported.push(err.message) }
  );
  assert.equal(await adapter.fetchValue(), 120n);
  assert.deepEqual(reported, ["Binance request failed: 451"]);
});

test("MedianAdapter fails only when every source fails", async () => {
  const adapter = new MedianAdapter("XLM_USD", [failing("a down"), failing("b down")], silent);
  await assert.rejects(adapter.fetchValue(), {
    message: "All 2 sources failed for XLM_USD: a down; b down",
  });
});

test("MedianAdapter requires at least one source", () => {
  assert.throws(() => new MedianAdapter("XLM_USD", []), /No sources configured/);
});

test("MedianAdapter reports sources that disagree beyond the limit", async () => {
  const reports: number[] = [];
  const adapter = new MedianAdapter("XLM_USD", [ok(1_000_000n), ok(1_100_000n)], {
    ...silent,
    maxDeviationBps: 200,
    onDeviation: (bps) => reports.push(bps),
  });
  // Median 1_050_000; each source is ~4.76% away.
  assert.equal(await adapter.fetchValue(), 1_050_000n);
  assert.deepEqual(reports, [476]);
});

test("MedianAdapter stays quiet when sources agree within the limit", async () => {
  let reported = false;
  const adapter = new MedianAdapter("XLM_USD", [ok(1_000_000n), ok(1_010_000n)], {
    ...silent,
    maxDeviationBps: 200,
    onDeviation: () => (reported = true),
  });
  await adapter.fetchValue();
  assert.equal(reported, false);
});
