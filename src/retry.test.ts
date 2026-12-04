import { test } from "node:test";
import assert from "node:assert/strict";
import { PermanentError, withRetry } from "./retry";

/** A sleep that records requested delays instead of waiting. */
function recordingSleep() {
  const delays: number[] = [];
  return { delays, sleep: async (ms: number) => void delays.push(ms) };
}

/** A function that fails `failures` times, then resolves "ok". */
function flaky(failures: number, makeError = () => new Error("transient")) {
  let calls = 0;
  const fn = async () => {
    calls++;
    if (calls <= failures) throw makeError();
    return "ok";
  };
  return { fn, calls: () => calls };
}

test("withRetry returns immediately on success", async () => {
  const { delays, sleep } = recordingSleep();
  const { fn, calls } = flaky(0);
  assert.equal(await withRetry(fn, { sleep }), "ok");
  assert.equal(calls(), 1);
  assert.deepEqual(delays, []);
});

test("withRetry retries transient errors with exponential backoff", async () => {
  const { delays, sleep } = recordingSleep();
  const retries: number[] = [];
  const { fn, calls } = flaky(2);
  const result = await withRetry(fn, {
    sleep,
    baseDelayMs: 100,
    onRetry: (_err, attempt) => retries.push(attempt),
  });
  assert.equal(result, "ok");
  assert.equal(calls(), 3);
  assert.deepEqual(delays, [100, 200]);
  assert.deepEqual(retries, [1, 2]);
});

test("withRetry gives up after the last attempt and rethrows", async () => {
  const { sleep } = recordingSleep();
  const { fn, calls } = flaky(5);
  await assert.rejects(withRetry(fn, { sleep, attempts: 3 }), { message: "transient" });
  assert.equal(calls(), 3);
});

test("withRetry does not retry a PermanentError", async () => {
  const { delays, sleep } = recordingSleep();
  const { fn, calls } = flaky(5, () => new PermanentError("feeder not authorized"));
  await assert.rejects(withRetry(fn, { sleep }), PermanentError);
  assert.equal(calls(), 1);
  assert.deepEqual(delays, []);
});

test("withRetry caps the delay at maxDelayMs", async () => {
  const { delays, sleep } = recordingSleep();
  const { fn } = flaky(4);
  await withRetry(fn, { sleep, attempts: 5, baseDelayMs: 1_000, maxDelayMs: 3_000 });
  assert.deepEqual(delays, [1_000, 2_000, 3_000, 3_000]);
});
