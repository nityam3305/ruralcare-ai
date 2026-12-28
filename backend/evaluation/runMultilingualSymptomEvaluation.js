import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { evaluateFixtures, loadMultilingualFixtures, runDeterministicFixture } from "./multilingualEvaluation.js";
import { generateConversationTurn } from "../services/conversationService.js";

const live = process.env.RURALCARE_AI_EVAL_LIVE === "true";
const requestedLimit = Number(process.env.RURALCARE_AI_EVAL_LIMIT || 100);
const limit = Math.max(1, Math.min(Number.isFinite(requestedLimit) ? requestedLimit : 100, 100));

function liveResult(result) {
  return {
    findings: (result.symptoms || []).map((finding) => ({ id: finding.id, present: finding.present, duration: finding.duration ?? null, severity: finding.severity ?? null, attributes: finding.attributes || {} })),
    answer: result.metadata?.contextualAnswer || null,
    clarification: result.conversationComplete !== true && /clarif/i.test(result.interactionType || "") || result.needsClarification === true,
    contradiction: Array.isArray(result.corrections) && result.corrections.length > 0,
    uncertainty: Array.isArray(result.unmappedFindings) && result.unmappedFindings.some((item) => item.status === "uncertain"),
    schemaValid: true,
  };
}

async function liveRunner(fixture) {
  const conversation = (fixture.context?.conversation || []).map((message) => ({ ...message }));
  const unresolved = fixture.context?.unresolvedQuestion;
  if (unresolved && !conversation.some((message) => message.questionKey === unresolved.questionKey)) conversation.push({ role: "assistant", content: unresolved.questionKey, questionKey: unresolved.questionKey });
  const result = await generateConversationTurn({ patient: { language: fixture.language }, vitals: {}, conversation, existingSymptoms: fixture.priorFindings || [], patientMessage: fixture.utterance, language: fixture.language });
  if (result.metadata?.source === "deterministic-fallback" ||
      result.metadata?.provider === "deterministic" || result.metadata?.fallbackUsed === true) {
    return { findings: [], answer: null, clarification: false, contradiction: false, uncertainty: false, schemaValid: false, providerFailed: true };
  }
  return liveResult(result);
}

const fixtures = (await loadMultilingualFixtures()).slice(0, limit);
if (live && !process.env.GROQ_API_KEY && process.env.RURALCARE_OFFLINE_MODE_ENABLED !== "true") {
  console.error(JSON.stringify({ success: false, code: "LIVE_PROVIDER_NOT_CONFIGURED" }));
  process.exitCode = 2;
} else {
  const report = await evaluateFixtures(fixtures, live ? liveRunner : runDeterministicFixture);
  const output = { mode: live ? "live-provider" : "deterministic-offline", generatedAt: new Date().toISOString(), ...report };
  if (process.env.RURALCARE_AI_EVAL_WRITE_REPORT === "true") {
    const directory = path.resolve("evaluation/results"); await mkdir(directory, { recursive: true }); await writeFile(path.join(directory, "latest.json"), JSON.stringify(output, null, 2), "utf8");
  }
  console.log(JSON.stringify(output, null, 2));
}
