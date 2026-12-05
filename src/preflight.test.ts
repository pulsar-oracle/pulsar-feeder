import { test } from "node:test";
import assert from "node:assert/strict";
import { findPreflightProblems } from "./preflight";

const ME = "GCY7PU7GZXXLJN4H5JOZRNUHCBC2IFHAJ64L4DWEURD3IGHG7MMO3EJ5";
const OTHER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

test("findPreflightProblems is empty when authorized for all feeds", () => {
  const problems = findPreflightProblems(
    { feeders: [OTHER, ME], feeds: ["XLM_USD", "BTC_USD", "ETH_USD"] },
    ME,
    ["XLM_USD", "BTC_USD"]
  );
  assert.deepEqual(problems, []);
});

test("findPreflightProblems flags an unauthorized feeder with the fix", () => {
  const problems = findPreflightProblems({ feeders: [OTHER], feeds: ["XLM_USD"] }, ME, ["XLM_USD"]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not authorized/);
  assert.match(problems[0], new RegExp(`add_feeder --feeder ${ME}`));
});

test("findPreflightProblems lists every unregistered active feed", () => {
  const problems = findPreflightProblems({ feeders: [ME], feeds: ["XLM_USD"] }, ME, [
    "XLM_USD",
    "BTC_USD",
    "ETH_USD",
  ]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not registered on the contract: BTC_USD, ETH_USD/);
});

test("findPreflightProblems reports both problems together", () => {
  const problems = findPreflightProblems({ feeders: [], feeds: [] }, ME, ["XLM_USD"]);
  assert.equal(problems.length, 2);
});
