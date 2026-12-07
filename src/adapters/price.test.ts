import { test } from "node:test";
import assert from "node:assert/strict";
import { toScaledPrice } from "./price";

test("toScaledPrice scales to 6 decimals and rounds", () => {
  assert.equal(toScaledPrice(1.05, "X"), 1_050_000n);
  assert.equal(toScaledPrice(0.1234567, "X"), 123_457n);
  assert.equal(toScaledPrice(67_000.5, "X"), 67_000_500_000n);
});

test("toScaledPrice rejects zero, negatives, NaN, Infinity and non-numbers", () => {
  for (const bad of [0, -1, NaN, Infinity, "1.5", null, undefined]) {
    assert.throws(() => toScaledPrice(bad, "Src"), /Invalid price from Src/, String(bad));
  }
});

test("toScaledPrice rejects prices that round to zero", () => {
  assert.throws(() => toScaledPrice(0.0000001, "Src"), /too small/);
});
