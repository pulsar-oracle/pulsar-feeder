import http from "node:http";

export interface FeedHealth {
  healthy: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface HealthReport {
  status: "ok" | "degraded";
  uptimeSeconds: number;
  feeds: Record<string, FeedHealth>;
}

/**
 * Tracks the last successful submission per feed. A feed is healthy if it
 * submitted within `staleAfterMs`; before its first success it gets the
 * same window as a startup grace period.
 */
export class HealthTracker {
  private readonly startedAt: number;
  private readonly lastSuccess = new Map<string, number>();
  private readonly lastError = new Map<string, string>();

  constructor(
    private readonly feeds: string[],
    private readonly staleAfterMs: number,
    private readonly now: () => number = Date.now
  ) {
    this.startedAt = now();
  }

  recordSuccess(feedId: string): void {
    this.lastSuccess.set(feedId, this.now());
    this.lastError.delete(feedId);
  }

  recordFailure(feedId: string, message: string): void {
    this.lastError.set(feedId, message);
  }

  report(): HealthReport {
    const now = this.now();
    const feeds: Record<string, FeedHealth> = {};
    for (const feed of this.feeds) {
      const last = this.lastSuccess.get(feed);
      feeds[feed] = {
        healthy: now - (last ?? this.startedAt) <= this.staleAfterMs,
        lastSuccessAt: last === undefined ? null : new Date(last).toISOString(),
        lastError: this.lastError.get(feed) ?? null,
      };
    }
    const allHealthy = Object.values(feeds).every((f) => f.healthy);
    return {
      status: allHealthy ? "ok" : "degraded",
      uptimeSeconds: Math.floor((now - this.startedAt) / 1000),
      feeds,
    };
  }
}

/**
 * Serve `GET /health` as JSON: 200 when every feed is healthy, 503 otherwise,
 * so container orchestrators and uptime monitors can act on it.
 */
export function startHealthServer(tracker: HealthTracker, port: number, host = "0.0.0.0"): http.Server {
  const server = http.createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (path !== "/health" || (req.method !== "GET" && req.method !== "HEAD")) {
      res.statusCode = 404;
      res.end();
      return;
    }
    const report = tracker.report();
    res.statusCode = report.status === "ok" ? 200 : 503;
    res.setHeader("content-type", "application/json");
    res.end(req.method === "HEAD" ? undefined : JSON.stringify(report));
  });
  server.listen(port, host);
  return server;
}
