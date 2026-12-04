import type { FeedAdapter } from "./index";

/** Median of a non-empty list of bigints (even counts round toward zero). */
export function medianOf(values: bigint[]): bigint {
  if (values.length === 0) throw new Error("medianOf: empty list");
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2n;
}

/**
 * Largest distance of any value from `median`, in basis points of the
 * median (100 bps = 1%). Returns 0 when the median is 0.
 */
export function maxDeviationBps(values: bigint[], median: bigint): number {
  if (median === 0n) return 0;
  const abs = (x: bigint) => (x < 0n ? -x : x);
  let worst = 0n;
  for (const v of values) {
    const bps = (abs(v - median) * 10_000n) / abs(median);
    if (bps > worst) worst = bps;
  }
  return Number(worst);
}

export interface MedianAdapterOptions {
  /** Called for each source that failed while others succeeded. */
  onSourceError?: (err: Error) => void;
  /** Threshold for `onDeviation`, in basis points. Default 200 (2%). */
  maxDeviationBps?: number;
  /** Called when responding sources disagree by more than `maxDeviationBps`. */
  onDeviation?: (deviationBps: number, values: bigint[], median: bigint) => void;
}

/**
 * Combines several sources for one feed into a single value.
 *
 * All sources are queried in parallel and the median of the ones that
 * respond is returned, so one source being down, rate-limited or
 * geo-blocked doesn't stop the feeder from submitting, and a single
 * source returning an outlier is damped. Fails only if every source fails.
 *
 * With only two sources the median is their average, so a broken source
 * still moves the result. Large disagreements are reported through
 * `onDeviation` so the operator can investigate.
 */
export class MedianAdapter implements FeedAdapter {
  private readonly onSourceError: (err: Error) => void;
  private readonly maxDeviationBps: number;
  private readonly onDeviation: NonNullable<MedianAdapterOptions["onDeviation"]>;

  constructor(
    public feedId: string,
    private readonly sources: FeedAdapter[],
    options: MedianAdapterOptions = {}
  ) {
    if (sources.length === 0) throw new Error(`No sources configured for ${feedId}`);
    this.onSourceError =
      options.onSourceError ?? ((err) => console.warn(`[${feedId}] source failed: ${err.message}`));
    this.maxDeviationBps = options.maxDeviationBps ?? 200;
    this.onDeviation =
      options.onDeviation ??
      ((bps, values) =>
        console.warn(
          `[${feedId}] sources disagree by ${(bps / 100).toFixed(2)}% ` +
            `(limit ${(this.maxDeviationBps / 100).toFixed(2)}%): ${values.join(", ")}`
        ));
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

    const median = medianOf(values);
    const deviation = maxDeviationBps(values, median);
    if (deviation > this.maxDeviationBps) this.onDeviation(deviation, values, median);
    return median;
  }
}
