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
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Run `fn`, retrying with exponential backoff when it throws, unless the
 * error is a `PermanentError` or the attempts are used up. Rethrows the
 * last error.
 */
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = 3,
    baseDelayMs = 1_000,
    maxDelayMs = 10_000,
    onRetry,
    sleep = defaultSleep,
  } = options;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof PermanentError || attempt >= attempts) throw err;
      const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      onRetry?.(err as Error, attempt, delayMs);
      await sleep(delayMs);
    }
  }
}
