import { test } from "node:test";
import assert from "node:assert/strict";
import { xdr } from "@stellar/stellar-sdk";
import { assertAccepted, networkPassphrase, rpcOptions } from "./submitter";
import { PermanentError } from "./retry";

test("assertAccepted passes PENDING and DUPLICATE", () => {
  assert.doesNotThrow(() => assertAccepted({ status: "PENDING" }, "XLM_USD"));
  assert.doesNotThrow(() => assertAccepted({ status: "DUPLICATE" }, "XLM_USD"));
});

test("assertAccepted treats TRY_AGAIN_LATER as a transient failure", () => {
  assert.throws(
    () => assertAccepted({ status: "TRY_AGAIN_LATER" }, "XLM_USD"),
    (err: Error) => !(err instanceof PermanentError) && /retry later/.test(err.message)
  );
});

test("assertAccepted reports the result code for ERROR", () => {
  // feeCharged = 100, result = txBadSeq (-5), ext = v0
  const errorResult = xdr.TransactionResult.fromXDR("0000000000000064fffffffb00000000", "hex");
  assert.throws(() => assertAccepted({ status: "ERROR", errorResult }, "XLM_USD"), {
    message: "Transaction rejected for XLM_USD: txBadSeq",
  });
});

test("assertAccepted tolerates a missing error result", () => {
  assert.throws(() => assertAccepted({ status: "ERROR" }, "XLM_USD"), {
    message: "Transaction rejected for XLM_USD: unknown",
  });
});

test("networkPassphrase uses the override, else the network's", () => {
  assert.match(networkPassphrase({ network: "testnet" }), /Test SDF Network/);
  assert.match(networkPassphrase({ network: "mainnet" }), /Public Global Stellar Network/);
  assert.equal(
    networkPassphrase({ network: "testnet", networkPassphrase: "Standalone Network ; February 2017" }),
    "Standalone Network ; February 2017"
  );
});

test("rpcOptions allows http only for http:// URLs", () => {
  assert.equal(rpcOptions("http://localhost:8000/rpc").allowHttp, true);
  assert.equal(rpcOptions("https://soroban-testnet.stellar.org").allowHttp, false);
});
