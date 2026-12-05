import { loadConfig } from "./config";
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
  health: HealthTracker
) {
  for (const adapter of adapters) {
    try {
      const value = await adapter.fetchValue();
      // Transient RPC/network failures are retried with backoff; contract
      // rejections and on-chain failures are not (see submitter.ts).
      await withRetry(() => submitFeedValue(config, adapter.feedId, value), {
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
  runEvery(
    () => runCycle(adapters, config, health),
    config.intervalSeconds * 1000,
    (elapsedMs) =>
      console.warn(
        `Cycle took ${Math.round(elapsedMs / 1000)}s, longer than the ` +
          `${config.intervalSeconds}s interval; next cycle starts immediately`
      )
  );
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
