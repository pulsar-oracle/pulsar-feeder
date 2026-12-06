import { test } from "node:test";
import assert from "node:assert/strict";
import { runEvery } from "./scheduler";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("runEvery never runs the task concurrently, even when it overruns", async () => {
  let running = 0;
  let maxConcurrent = 0;
  let runs = 0;
  let overruns = 0;

  const stop = runEvery(
    async () => {
      running++;
      runs++;
      maxConcurrent = Math.max(maxConcurrent, running);
      await sleep(30); // longer than the 10ms interval
      running--;
    },
    10,
    () => overruns++
  );

  await sleep(150);
  stop();
  await sleep(40); // let any in-flight run finish

  assert.equal(maxConcurrent, 1);
  assert.ok(runs >= 2, `expected multiple runs, got ${runs}`);
  assert.ok(overruns >= 1, "expected overrun callback to fire");
});

test("runEvery keeps going after the task throws", async () => {
  let runs = 0;
  const originalError = console.error;
  console.error = () => {};
  try {
    const stop = runEvery(async () => {
      runs++;
      throw new Error("boom");
    }, 5);
    await sleep(40);
    stop();
  } finally {
    console.error = originalError;
  }
  assert.ok(runs >= 2, `expected the loop to continue, got ${runs} runs`);
});

test("stop prevents further runs", async () => {
  let runs = 0;
  const stop = runEvery(async () => {
    runs++;
  }, 5);
  await sleep(1);
  stop();
  const after = runs;
  await sleep(30);
  assert.equal(runs, after);
});

test("stop resolves only after the run in progress finishes", async () => {
  let finished = 0;
  let started = 0;
  const stop = runEvery(async () => {
    started++;
    await sleep(40);
    finished++;
  }, 1000);
  await sleep(5); // first run is in progress
  await stop();
  assert.equal(finished, 1);
  await sleep(20);
  assert.equal(started, 1, "no new run after stop");
});

test("stop resolves straight away between runs", async () => {
  const stop = runEvery(async () => {}, 60_000);
  await sleep(5); // first run done; waiting on the next interval
  const begin = Date.now();
  await stop();
  assert.ok(Date.now() - begin < 20, "stop should not wait for the next interval");
});
