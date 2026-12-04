import type { FeedAdapter } from "./index";

/** Median of a non-empty list of bigints (even counts round toward zero). */
export function medianOf(values: bigint[]): bigint {
  if (values.length === 0) throw new Error("medianOf: empty list");
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2n;
}

/**
 * Combines several sources for one feed into a single value.
 *
 * All sources are queried in parallel and the median of the ones that
 * respond is returned, so one source being down, rate-limited or
 * geo-blocked doesn't stop the feeder from submitting, and a single
 * source returning an outlier is damped. Fails only if every source fails.
 */
export class MedianAdapter implements FeedAdapter {
  constructor(
    public feedId: string,
    private readonly sources: FeedAdapter[],
    private readonly onSourceError: (err: Error) => void = (err) =>
      console.warn(`[${feedId}] source failed: ${err.message}`)
  ) {
    if (sources.length === 0) throw new Error(`No sources configured for ${feedId}`);
  }

  async fetchValue(): Promise<bigint> {
    const results = await Promise.allSettled(this.sources.map((s) => s.fetchValue()));

    const values: bigint[] = [];
    const errors: Error[] = [];
    for (const result of results) {
      if (result.status === "fulfilled") values.push(result.value);
      else errors.push(result.reason as Error);
    }

    if (values.length === 0) {
      throw new Error(
        `All ${errors.length} sources failed for ${this.feedId}: ` +
          errors.map((e) => e.message).join("; ")
      );
    }
    errors.forEach((err) => this.onSourceError(err));
    return medianOf(values);
  }
}
