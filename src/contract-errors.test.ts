import assert from "node:assert/strict";
import test from "node:test";
import { describeContractError } from "./contract-errors";

test("describeContractError explains a known contract error", () => {
  const out = describeContractError(
    "HostError: Error(Contract, #3)\n\nEvent log (newest first): ..."
  );
  assert.match(out, /not authorized/);
  assert.match(out, /add_feeder/);
  assert.match(out, /Error\(Contract, #3\)/);
});

test("describeContractError maps every documented code", () => {
  for (let code = 1; code <= 5; code++) {
    const out = describeContractError(`Error(Contract, #${code})`);
    assert.notEqual(out, `Error(Contract, #${code})`, `code ${code} has no description`);
  }
});

test("describeContractError leaves unknown codes and other errors alone", () => {
  assert.equal(describeContractError("Error(Contract, #99)"), "Error(Contract, #99)");
  assert.equal(
    describeContractError("HostError: Error(WasmVm, InvalidAction)"),
    "HostError: Error(WasmVm, InvalidAction)"
  );
});
