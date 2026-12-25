/** A connection that comes and goes must not send the same request over and over. */
export const RETRY_INTERVAL = 60_000;

/**
 * Runs `attempt` at once, or when the interval since the last real attempt has passed. Asking in
 * the meantime postpones it instead of dropping it. `attempt` resolves to whether it did anything.
 */
export function createRetry(attempt: () => Promise<boolean>) {
  let nextAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    retry() {
      if (timer !== null) return;
      timer = setTimeout(
        async () => {
          const startedAt = Date.now();
          if (await attempt()) nextAt = startedAt + RETRY_INTERVAL;
          timer = null;
        },
        Math.max(0, nextAt - Date.now())
      );
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
