export function createTimer() {
  const startedAt = process.hrtime.bigint();

  return {
    elapsedMs() {
      const finishedAt = process.hrtime.bigint();

      return Number(finishedAt - startedAt) / 1_000_000;
    },
  };
}

export async function measureAsync(operation) {
  const timer = createTimer();

  const result = await operation();

  return {
    result,
    durationMs: Number(timer.elapsedMs().toFixed(2)),
  };
}

export function roundDuration(value) {
  const number = Number(value);

  return Number.isFinite(number)
    ? Number(number.toFixed(2))
    : 0;
}