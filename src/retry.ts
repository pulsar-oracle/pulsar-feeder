/**
 * An error that retrying won't fix, such as the contract rejecting the call
 * or a transaction failing on-chain. `withRetry` rethrows it immediately.
 */
export class PermanentError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PermanentError";
  }
}

export interface RetryOptions {
  /** Total attempts, including the first. Default 3. */
  attempts?: number;
  /** Delay before the first retry; doubles each time. Default 1000ms. */
  baseDelayMs?: number;
  /** Upper bound on any single delay. Default 10000ms. */
  maxDelayMs?: number;
  /** Called before each retry with the error, the attempt that failed, and the delay. */
  onRetry?: (err: Error, attempt: number, delayMs: number) => void;
  /** Once aborted, a failed attempt is rethrown instead of retried. */
  signal?: AbortSignal;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wait for `sleep(ms)`, or less if `signal` is aborted first. */
function backoff(sleep: (ms: number) => Promise<void>, ms: number, signal?: AbortSignal) {
  if (!signal) return sleep(ms);
  return new Promise<void>((resolve) => {
    // Remove the listener either way: the shutdown signal lives as long as
    // the process, so leftover listeners would pile up across retries.
    const done = () => {
      signal.removeEventListener("abort", done);
      resolve();
    };
    signal.addEventListener("abort", done);
    void sleep(ms).then(done);
  });
}

/**
 * Run `fn`, retrying with exponential backoff when it throws, unless the
 * error is a `PermanentError`, the attempts are used up, or `signal` has
 * been aborted (e.g. the feeder is shutting down). Rethrows the last error.
 */
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = 3,
    baseDelayMs = 1_000,
    maxDelayMs = 10_000,
    onRetry,
    signal,
    sleep = defaultSleep,
  } = options;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof PermanentError || attempt >= attempts || signal?.aborted) throw err;
      const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      onRetry?.(err as Error, attempt, delayMs);
      await backoff(sleep, delayMs, signal);
      if (signal?.aborted) throw err;
    }
  }
}
