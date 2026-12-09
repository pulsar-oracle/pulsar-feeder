// Feeder node configuration — loaded from environment variables

export interface Config {
  network: "testnet" | "mainnet";
  rpcUrl: string;
  /** Overrides the passphrase implied by `network`, e.g. for a local quickstart network. */
  networkPassphrase?: string;
  contractId: string;
  secretKey: string;
  intervalSeconds: number;
  activeFeeds: string[];
  /** Warn when a source differs from the median by more than this (basis points). */
  maxSourceDeviationBps: number;
  /** Port for the GET /health endpoint; unset disables it. */
  healthPort?: number;
}

function parseNetwork(value: string | undefined): "testnet" | "mainnet" {
  const network = value ?? "testnet";
  if (network !== "testnet" && network !== "mainnet") {
    throw new Error(
      `Invalid STELLAR_NETWORK: "${network}" (expected "testnet" or "mainnet")`
    );
  }
  return network;
}

function parseIntervalSeconds(value: string | undefined): number {
  const interval = parseInt(value ?? "60", 10);
  if (!Number.isFinite(interval) || interval <= 0) {
    throw new Error(`Invalid SUBMISSION_INTERVAL: "${value}"`);
  }
  return interval;
}

function parseDeviationBps(value: string | undefined): number {
  const raw = value ?? "200";
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    throw new Error(
      `Invalid MAX_SOURCE_DEVIATION_BPS: "${value}" (expected a positive integer, e.g. 200 = 2%)`
    );
  }
  return Number(raw);
}

function parseHealthPort(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`Invalid HEALTH_PORT: "${value}" (expected 1-65535)`);
  }
  return port;
}

export function loadConfig(): Config {
  const required = (key: string): string => {
    const val = process.env[key];
    if (!val) throw new Error(`Missing required env var: ${key}`);
    return val;
  };

  return {
    network: parseNetwork(process.env.STELLAR_NETWORK),
    networkPassphrase: process.env.NETWORK_PASSPHRASE?.trim() || undefined,
    rpcUrl: process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org",
    contractId: required("PULSAR_CONTRACT_ID"),
    secretKey: required("FEEDER_SECRET_KEY"),
    intervalSeconds: parseIntervalSeconds(process.env.SUBMISSION_INTERVAL),
    activeFeeds: (process.env.ACTIVE_FEEDS ?? "XLM_USD").split(",").map((f) => f.trim()),
    maxSourceDeviationBps: parseDeviationBps(process.env.MAX_SOURCE_DEVIATION_BPS),
    healthPort: parseHealthPort(process.env.HEALTH_PORT),
  };
}

/** Return the Horizon URL for the current network */
export function horizonUrl(config: Config): string {
  return config.network === "mainnet"
    ? "https://horizon.stellar.org"
    : "https://horizon-testnet.stellar.org";
}

/**
 * Load variables from a `.env` file (by default in the working directory)
 * if it exists, as the setup instructions describe. Variables already set
 * in the environment take precedence, so a shell export or Docker's
 * `--env-file` still overrides the file. Returns whether a file was loaded.
 */
export function loadDotEnv(path = ".env"): boolean {
  try {
    process.loadEnvFile(path);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}
