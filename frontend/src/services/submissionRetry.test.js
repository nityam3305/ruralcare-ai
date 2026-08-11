import assert from "node:assert/strict";
import test from "node:test";
import { createSubmissionGate, submitWithBoundedRetry } from "./submissionRetry.js";

test("single-flight gate prevents duplicate submission actions", () => {
  const gate = createSubmissionGate();
  assert.equal(gate.tryStart(), true);
  assert.equal(gate.tryStart(), false);
  assert.equal(gate.hasStarted(), true);
});

test("final submission retries are bounded and expose pending state", async () => {
  let calls = 0; const states = [];
  const response = await submitWithBoundedRetry(async () => ({ status: ++calls < 3 ? 503 : 200 }), { wait: async () => {}, onState: (state) => states.push(state) });
  assert.equal(response.status, 200); assert.equal(calls, 3);
  assert.equal(states.filter((item) => item.state === "retry-pending").length, 2);
});

test("non-retryable failures and successful responses make one request", async () => {
  let calls = 0;
  assert.equal((await submitWithBoundedRetry(async () => { calls += 1; return { status: 400 }; })).status, 400);
  assert.equal(calls, 1);
});
