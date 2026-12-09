import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, loadDotEnv, horizonUrl } from "./config";

const REQUIRED_ENV = {
  PULSAR_CONTRACT_ID: "CCONTRACT",
  FEEDER_SECRET_KEY: "SSECRET",
};

function withEnv(overrides: Record<string, string | undefined>, fn: () => void) {
  const original: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    original[key] = process.env[key];
  }
  try {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fn();
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("loadConfig throws when a required var is missing", () => {
  withEnv({ PULSAR_CONTRACT_ID: undefined, FEEDER_SECRET_KEY: undefined }, () => {
    assert.throws(() => loadConfig(), /Missing required env var: PULSAR_CONTRACT_ID/);
  });
});

test("loadConfig defaults network to testnet", () => {
  withEnv({ ...REQUIRED_ENV, STELLAR_NETWORK: undefined }, () => {
    assert.equal(loadConfig().network, "testnet");
  });
});

test("loadConfig rejects an invalid STELLAR_NETWORK", () => {
  withEnv({ ...REQUIRED_ENV, STELLAR_NETWORK: "devnet" }, () => {
    assert.throws(() => loadConfig(), /Invalid STELLAR_NETWORK/);
  });
});

test("loadConfig rejects a non-numeric SUBMISSION_INTERVAL", () => {
  withEnv({ ...REQUIRED_ENV, SUBMISSION_INTERVAL: "soon" }, () => {
    assert.throws(() => loadConfig(), /Invalid SUBMISSION_INTERVAL/);
  });
});

test("loadConfig rejects a non-positive SUBMISSION_INTERVAL", () => {
  withEnv({ ...REQUIRED_ENV, SUBMISSION_INTERVAL: "0" }, () => {
    assert.throws(() => loadConfig(), /Invalid SUBMISSION_INTERVAL/);
  });
});

test("loadConfig splits and trims ACTIVE_FEEDS", () => {
  withEnv({ ...REQUIRED_ENV, ACTIVE_FEEDS: "XLM_USD, BTC_USD ,ETH_USD" }, () => {
    assert.deepEqual(loadConfig().activeFeeds, ["XLM_USD", "BTC_USD", "ETH_USD"]);
  });
});

test("loadConfig defaults MAX_SOURCE_DEVIATION_BPS to 200 (2%)", () => {
  withEnv({ ...REQUIRED_ENV, MAX_SOURCE_DEVIATION_BPS: undefined }, () => {
    assert.equal(loadConfig().maxSourceDeviationBps, 200);
  });
  withEnv({ ...REQUIRED_ENV, MAX_SOURCE_DEVIATION_BPS: "50" }, () => {
    assert.equal(loadConfig().maxSourceDeviationBps, 50);
  });
});

test("loadConfig rejects an invalid MAX_SOURCE_DEVIATION_BPS", () => {
  for (const bad of ["0", "-5", "1.5", "2%", ""]) {
    withEnv({ ...REQUIRED_ENV, MAX_SOURCE_DEVIATION_BPS: bad }, () => {
      assert.throws(() => loadConfig(), /Invalid MAX_SOURCE_DEVIATION_BPS/, `value ${bad}`);
    });
  }
});

test("loadConfig leaves HEALTH_PORT disabled unless set", () => {
  withEnv({ ...REQUIRED_ENV, HEALTH_PORT: undefined }, () => {
    assert.equal(loadConfig().healthPort, undefined);
  });
  withEnv({ ...REQUIRED_ENV, HEALTH_PORT: "8080" }, () => {
    assert.equal(loadConfig().healthPort, 8080);
  });
});

test("loadConfig rejects an invalid HEALTH_PORT", () => {
  for (const bad of ["0", "65536", "http", "80.5"]) {
    withEnv({ ...REQUIRED_ENV, HEALTH_PORT: bad }, () => {
      assert.throws(() => loadConfig(), /Invalid HEALTH_PORT/, `value ${bad}`);
    });
  }
});

test("horizonUrl picks mainnet vs testnet endpoint", () => {
  withEnv({ ...REQUIRED_ENV, STELLAR_NETWORK: "mainnet" }, () => {
    assert.equal(horizonUrl(loadConfig()), "https://horizon.stellar.org");
  });
  withEnv({ ...REQUIRED_ENV, STELLAR_NETWORK: "testnet" }, () => {
    assert.equal(horizonUrl(loadConfig()), "https://horizon-testnet.stellar.org");
  });
});

test("loadDotEnv loads a .env file without overriding the environment", () => {
  const dir = mkdtempSync(join(tmpdir(), "pulsar-env-"));
  const file = join(dir, ".env");
  writeFileSync(file, "# comment\nPULSAR_TEST_FROM_FILE=file\nPULSAR_TEST_SET=file\n");
  withEnv({ PULSAR_TEST_FROM_FILE: undefined, PULSAR_TEST_SET: "shell" }, () => {
    try {
      assert.equal(loadDotEnv(file), true);
      assert.equal(process.env.PULSAR_TEST_FROM_FILE, "file");
      assert.equal(process.env.PULSAR_TEST_SET, "shell");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

test("loadDotEnv is a no-op when the file doesn't exist", () => {
  assert.equal(loadDotEnv(join(tmpdir(), "pulsar-no-such-dir", ".env")), false);
});

test("loadDotEnv surfaces errors other than a missing file", () => {
  const dir = mkdtempSync(join(tmpdir(), "pulsar-env-"));
  try {
    assert.throws(() => loadDotEnv(dir)); // a directory, not a file
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("loadConfig reads an optional NETWORK_PASSPHRASE", () => {
  withEnv({ ...REQUIRED_ENV, NETWORK_PASSPHRASE: undefined }, () => {
    assert.equal(loadConfig().networkPassphrase, undefined);
  });
  withEnv({ ...REQUIRED_ENV, NETWORK_PASSPHRASE: "  Standalone Network ; February 2017 " }, () => {
    assert.equal(loadConfig().networkPassphrase, "Standalone Network ; February 2017");
  });
  withEnv({ ...REQUIRED_ENV, NETWORK_PASSPHRASE: "  " }, () => {
    assert.equal(loadConfig().networkPassphrase, undefined);
  });
});
