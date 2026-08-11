const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export function createSubmissionGate() {
  let started = false;
  return { tryStart() { if (started) return false; started = true; return true; }, hasStarted() { return started; } };
}

export async function submitWithBoundedRetry(request, { maxAttempts = 3, delaysMs = [0, 750, 2000], wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onState = () => {} } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1) { onState({ state: "retry-pending", attempt }); await wait(delaysMs[attempt - 1] ?? 2000); }
    try {
      onState({ state: "submitting", attempt });
      const response = await request(attempt);
      if (!RETRYABLE_STATUS.has(response.status) || attempt === maxAttempts) return response;
      lastError = new Error(`Retryable response: ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) throw error;
    }
  }
  throw lastError || new Error("Assessment submission failed.");
}
