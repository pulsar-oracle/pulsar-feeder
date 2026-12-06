import { loadConfig, loadDotEnv } from "./config";
import { BinanceAdapter, CoinGeckoAdapter, MedianAdapter } from "./adapters";
import type { FeedAdapter } from "./adapters";
import { submitFeedValue } from "./submitter";
import { runEvery } from "./scheduler";
import { withRetry } from "./retry";
import { runPreflight } from "./preflight";
import { HealthTracker, startHealthServer } from "./health";

async function runCycle(
  adapters: FeedAdapter[],
  config: ReturnType<typeof loadConfig>,
  health: HealthTracker,
  shutdown: AbortSignal
) {
  for (const adapter of adapters) {
    // When shutting down, finish the feed in progress but don't start another.
    if (shutdown.aborted) return;
    try {
      const value = await adapter.fetchValue();
      // Transient RPC/network failures are retried with backoff; contract
      // rejections and on-chain failures are not (see submitter.ts).
      await withRetry(() => submitFeedValue(config, adapter.feedId, value), {
        signal: shutdown,
        onRetry: (err, attempt, delayMs) =>
          console.warn(
            `[${adapter.feedId}] submit attempt ${attempt} failed (${err.message}); ` +
              `retrying in ${delayMs}ms`
          ),
      });
      health.recordSuccess(adapter.feedId);
      console.log(`[${adapter.feedId}] ✓ submitted ${value}`);
    } catch (err) {
      health.recordFailure(adapter.feedId, (err as Error).message);
      console.error(`[${adapter.feedId}] ✗ error:`, (err as Error).message);
    }
  }
}

async function main() {
  loadDotEnv();
  const config = loadConfig();
  console.log(`Pulsar feeder starting on ${config.network}`);
  console.log(`Active feeds: ${config.activeFeeds.join(", ")}`);

  // A feed counts as unhealthy once it has gone three intervals without a
  // successful submission.
  const health = new HealthTracker(config.activeFeeds, 3 * config.intervalSeconds * 1000);
  if (config.healthPort !== undefined) {
    startHealthServer(health, config.healthPort);
    console.log(`Health endpoint on :${config.healthPort}/health`);
  }

  // Surface setup problems (feeder not authorized, feed not registered) once
  // with the fix, instead of only as repeated rejections every cycle.
  await runPreflight(config);

  // Each feed takes the median of every source that responds, so a single
  // exchange outage or outlier doesn't block or skew the submission.
  // Sources that disagree by more than MAX_SOURCE_DEVIATION_BPS are logged.
  const adapters: FeedAdapter[] = config.activeFeeds.map(
    (feedId) =>
      new MedianAdapter(feedId, [new CoinGeckoAdapter(feedId), new BinanceAdapter(feedId)], {
        maxDeviationBps: config.maxSourceDeviationBps,
      })
  );

  // Run immediately, then on interval. Cycles never overlap: a slow cycle
  // delays the next one instead of racing it on the account sequence number.
  const shutdown = new AbortController();
  const stop = runEvery(
    () => runCycle(adapters, config, health, shutdown.signal),
    config.intervalSeconds * 1000,
    (elapsedMs) =>
      console.warn(
        `Cycle took ${Math.round(elapsedMs / 1000)}s, longer than the ` +
          `${config.intervalSeconds}s interval; next cycle starts immediately`
      )
  );

  // Exit cleanly on `docker stop`, Kubernetes or Ctrl-C: let the submission
  // in progress confirm, skip the rest of the cycle, then exit. A second
  // signal exits immediately. Without these handlers, Node running as PID 1
  // in a container ignores SIGTERM and is only killed when the stop timeout
  // runs out.
  const onSignal = (signal: NodeJS.Signals) => {
    if (shutdown.signal.aborted) {
      console.warn(`${signal} received again; exiting now`);
      process.exit(1);
    }
    console.log(`${signal} received; finishing the current submission before exiting`);
    shutdown.abort();
    void stop().then(() => {
      console.log("Feeder stopped");
      process.exit(0);
    });
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
