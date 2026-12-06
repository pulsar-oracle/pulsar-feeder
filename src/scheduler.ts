/**
 * Run `task` immediately, then again every `intervalMs`, never overlapping.
 *
 * Unlike `setInterval`, the next run is only scheduled once the current one
 * has finished. A slow cycle (e.g. waiting on transaction confirmation)
 * therefore can't start a second cycle in parallel that submits from the
 * same account and fails on a stale sequence number.
 *
 * Returns a function that stops the loop. The promise it returns resolves
 * once the run in progress, if any, has finished, so a shutdown can wait
 * for it instead of cutting a submission off halfway.
 */
export function runEvery(
  task: () => Promise<void>,
  intervalMs: number,
  onOverrun?: (elapsedMs: number) => void
): () => Promise<void> {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const run = async () => {
    const started = Date.now();
    try {
      await task();
    } catch (err) {
      console.error("Cycle failed:", (err as Error).message);
    }
    if (stopped) return;

    const elapsed = Date.now() - started;
    if (elapsed > intervalMs) onOverrun?.(elapsed);
    timer = setTimeout(tick, Math.max(0, intervalMs - elapsed));
  };
  const tick = () => {
    current = run();
  };

  tick();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    return current;
  };
}
