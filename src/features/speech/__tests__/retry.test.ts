import { createRetry, RETRY_INTERVAL } from '../retry';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('does not hold up a reconnect after an attempt with nothing to do', async () => {
  const attempt = jest.fn(async () => false);
  const { retry } = createRetry(attempt);
  retry();
  await jest.advanceTimersByTimeAsync(0);
  retry();
  await jest.advanceTimersByTimeAsync(0);
  expect(attempt).toHaveBeenCalledTimes(2);
});

it('postpones instead of dropping, and never sends more than once per interval', async () => {
  const attempt = jest.fn(async () => true);
  const { retry, cancel } = createRetry(attempt);
  retry();
  await jest.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 10; i++) retry();
  await jest.advanceTimersByTimeAsync(RETRY_INTERVAL - 1);
  expect(attempt).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(1);
  expect(attempt).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(10 * RETRY_INTERVAL);
  expect(attempt).toHaveBeenCalledTimes(2);
  retry();
  cancel();
  await jest.advanceTimersByTimeAsync(RETRY_INTERVAL);
  expect(attempt).toHaveBeenCalledTimes(2);
});
