# Pulsar Feeder

> Off-chain feeder node for the [Pulsar](https://github.com/pulsar-oracle/pulsar-contracts) decentralized oracle network on Stellar.

Feeder nodes fetch data from external sources (CEXs, price APIs, etc.), sign it with the operator's key, and submit it to the Pulsar aggregator contract on Soroban. The more independent operators, the more decentralized and reliable the network.

## Related Repositories

| Repository | Contents |
|------------|----------|
| [pulsar-contracts](https://github.com/pulsar-oracle/pulsar-contracts) | Soroban aggregator contract (Rust) |
| **pulsar-feeder** (this repo) | Off-chain feeder node (TypeScript) |
| [pulsar-frontend](https://github.com/pulsar-oracle/pulsar-frontend) | Landing page |

## Project Structure

```
pulsar-feeder/
├── src/
│   ├── index.ts        # Entry point
│   ├── config.ts       # Environment config loading & validation
│   ├── submitter.ts    # Stellar transaction builder & submitter
│   ├── contract-errors.ts  # Decodes the contract's error codes
│   └── adapters/       # Data source adapters (CoinGecko, Binance, ...)
├── .env.example
├── Dockerfile
├── package.json
└── tsconfig.json
```

## Getting Started

Prerequisites: Node.js 20.12 or newer and a funded Stellar account.

```bash
git clone https://github.com/pulsar-oracle/pulsar-feeder.git
cd pulsar-feeder
npm install

cp .env.example .env
# Edit .env: FEEDER_SECRET_KEY, PULSAR_CONTRACT_ID, SOROBAN_RPC_URL, ACTIVE_FEEDS

npm run build
npm run start
```

| Variable | Description | Default |
|----------|-------------|---------|
| `STELLAR_NETWORK` | `testnet` or `mainnet` | `testnet` |
| `SOROBAN_RPC_URL` | Soroban RPC endpoint | `https://soroban-testnet.stellar.org` |
| `NETWORK_PASSPHRASE` | Overrides the passphrase implied by `STELLAR_NETWORK`, e.g. `Standalone Network ; February 2017` for a local network started with `stellar container start local` (use `http://localhost:8000/rpc` as `SOROBAN_RPC_URL`) | derived from `STELLAR_NETWORK` |
| `PULSAR_CONTRACT_ID` | Deployed aggregator contract ID. Pulsar's Testnet contract is [`CAPWRBNZUJQDKAGWF4HSKO65BTEUYSHFPUCPYDIE6PZ2FMHQDL3ZR4LI`](https://stellar.expert/explorer/testnet/contract/CAPWRBNZUJQDKAGWF4HSKO65BTEUYSHFPUCPYDIE6PZ2FMHQDL3ZR4LI) | — |
| `FEEDER_SECRET_KEY` | Feeder's Stellar secret key | — |
| `SUBMISSION_INTERVAL` | Seconds between submissions | `60` |
| `ACTIVE_FEEDS` | Comma-separated feed IDs, e.g. `XLM_USD,BTC_USD` | `XLM_USD` |
| `MAX_SOURCE_DEVIATION_BPS` | Warn when a source is this far from the median (basis points, 100 = 1%) | `200` |
| `HEALTH_PORT` | Serve `GET /health` on this port | disabled |

Settings are read from `.env` in the working directory if it exists. Variables already set in the environment take precedence over the file.

### Running with Docker

With Compose: `docker compose up -d` (see `docker-compose.yml`). Or directly:

```bash
docker build -t pulsar-feeder .
docker run -d --name pulsar-feeder --restart unless-stopped --env-file .env pulsar-feeder
```

The image runs as an unprivileged user and serves the [health check](#health-check) on port 8080, which Docker's `HEALTHCHECK` polls, so `docker ps` shows the container as `unhealthy` once a feed stops submitting. Docker alone doesn't restart unhealthy containers; Compose with an autoheal sidecar, Kubernetes, or an uptime monitor can act on it. Give `docker stop` time for a submission in progress to confirm (`docker stop -t 30`, or `stop_grace_period: 30s` in Compose).

## How Prices Are Sourced

Each feed queries every configured source (currently CoinGecko and Binance) in parallel and submits the **median** of the ones that respond. If a source is down, rate-limited or geo-blocked, the feeder logs a warning and carries on with the rest; it skips a feed only when every source fails.

If the responding sources disagree by more than `MAX_SOURCE_DEVIATION_BPS`, the feeder logs a warning with each source's value. With two sources the median is their average, so a large gap usually means one of them is wrong and worth investigating.

## Startup Check

The contract only accepts submissions from feeders the admin has approved (`add_feeder`), for feeds that are registered (`register_feed`). On startup the feeder reads both lists from the contract (a free, read-only simulation) and logs what to fix if this feeder isn't approved or any of `ACTIVE_FEEDS` isn't registered, including the exact admin command. It keeps running either way, so it starts submitting as soon as the admin fixes the setup.

## Submission Retries

Transient failures (network errors, RPC congestion, a stale sequence number, confirmation timeouts) are retried up to 3 times with exponential backoff. Failures retrying can't fix are not: the contract rejecting the call (e.g. the feeder isn't authorized yet), a transaction that failed on-chain, or an invalid secret key.

When the contract rejects a submission, the log says why and what to do about it. The contract's error codes are decoded: `Error(Contract, #3)` becomes "this feeder is not authorized (ask the admin to run add_feeder)". Codes the feeder doesn't know are logged unchanged.

## Health Check

Set `HEALTH_PORT` to serve `GET /health`. It returns `200` while every active feed has submitted successfully within the last three intervals (newly started feeds get one such window to start), and `503` otherwise, so Docker, Kubernetes or an uptime monitor can restart or alert on a stuck feeder:

```json
{
  "status": "ok",
  "uptimeSeconds": 412,
  "feeds": {
    "XLM_USD": { "healthy": true, "lastSuccessAt": "2026-12-05T10:31:02.118Z", "lastError": null }
  }
}
```

## Stopping

On `SIGTERM` or `SIGINT` (`docker stop`, Kubernetes, Ctrl-C) the feeder lets the submission in progress confirm, skips the rest of the cycle and any retries, and exits. Between cycles it exits at once. A second signal exits immediately. If the process is killed before a submission confirms, the transaction may still land; it just isn't logged.

## Supported Feeds

| Feed ID | CoinGecko id | Binance symbol |
|---------|--------------|----------------|
| `XLM_USD` | `stellar` | `XLMUSDT` |
| `BTC_USD` | `bitcoin` | `BTCUSDT` |
| `ETH_USD` | `ethereum` | `ETHUSDT` |

Prices are scaled by 1,000,000 (`$0.12` is `120000`). A feed in `ACTIVE_FEEDS` that a source doesn't map is reported as that source failing; the others still count.

## Adding a Data Source

Implement the `FeedAdapter` interface in `src/adapters/`, using `fetchJson` from `src/adapters/http.ts` so requests time out:

```ts
export interface FeedAdapter {
  feedId: string;                 // e.g. "XLM_USD"
  fetchValue(): Promise<bigint>;  // scaled by 1_000_000
}
```

Then add it to the `MedianAdapter` source list in `src/index.ts`.

## Development

```bash
npm run dev     # run with ts-node
npm test        # node:test suite
npm run lint
```

## Contributing

1. Fork the repository and create a feature branch
2. Run `npm run lint` and `npm test` before committing
3. Open a Pull Request

## License

MIT — see [LICENSE](./LICENSE).
