import express from "express";

import {
  SAFETY_NOTICE,
} from "../config/constants.js";

import {
  generateClinicalReasoning,
} from "../services/ollamaService.js";

import {
  createAssessmentFingerprint,
  getIdempotentAssessment,
  resolvePatientContext,
  saveAssessment,
  saveIdempotentAssessment,
  validIdempotencyKey,
} from "../services/auditService.js";

import {
  validateClinicalReasoningResponse,
} from "../services/responseValidator.js";

import {
  calculateTriage,
  evaluateImmediateCriticalSafety,
} from "../services/triageEngine.js";

import {
  parseAssessment,
} from "../utils/parser.js";

import {
  createFallbackReasoning,
  sanitizeClinicalReasoning,
} from "../utils/sanitizer.js";

import {
  createTimer,
  roundDuration,
} from "../utils/timer.js";

import {
  validateAssessment,
  validateEmergencyAssessment,
} from "../utils/validator.js";

const router = express.Router();

const MAX_AI_ATTEMPTS = 2;
const RETRY_DELAY_MS = 500;
const HANDOFF_DESTINATIONS = new Set(["doctor", "emergency_department", "ambulance_transport", "local_escalation"]);

function validTimestamp(value, fallback) {
  const parsed = new Date(typeof value === "string" ? value : "");
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : fallback;
}

function sanitizeInitialComplaintContext(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const originalText = typeof value.originalText === "string" ? value.originalText.slice(0, 2000) : "";
  if (!originalText.trim()) return null;
  return {
    source: "initial-complaint", originalText,
    translatedText: typeof value.translatedText === "string" ? value.translatedText.slice(0, 2000) : null,
    language: typeof value.language === "string" ? value.language.trim().slice(0, 40) : "",
    verified: false,
    extractionStatus: ["pending", "complete", "failed"].includes(value.extractionStatus) ? value.extractionStatus : "complete",
    findings: Array.isArray(value.findings) ? value.findings.slice(0, 30).map((finding) => ({
      id: typeof finding?.id === "string" ? finding.id.slice(0, 100) : "",
      name: typeof finding?.name === "string" ? finding.name.slice(0, 160) : "",
      reviewStatus: ["confirmed", "rejected"].includes(finding?.reviewStatus) ? finding.reviewStatus : null,
      verified: false,
      duration: typeof finding?.duration === "string" && finding.duration.trim() ? finding.duration.trim().slice(0, 120) : null,
    })).filter((finding) => finding.id) : [],
  };
}

export function buildEmergencyHandoff({ input, safety, auth, createdAt }) {
  if (!safety?.active) return null;
  const requested = input && typeof input === "object" ? input : {};
  const status = requested.status === "initiated" ? "initiated" : "required";
  const destinationType = HANDOFF_DESTINATIONS.has(requested.destinationType) ? requested.destinationType : null;
  const notes = typeof requested.notes === "string" && requested.notes.trim() ? requested.notes.trim().slice(0, 500) : null;
  return {
    status,
    triggeredAt: validTimestamp(requested.triggeredAt, createdAt),
    initiatedAt: status === "initiated" ? validTimestamp(requested.initiatedAt, createdAt) : null,
    initiatedBy: status === "initiated" ? { userId: auth.staffId, role: auth.role } : null,
    reasonCodes: [...new Set((safety.rules || []).map((rule) => rule.id).filter(Boolean))],
    destinationType,
    notes,
    persistenceStatus: "server_saved",
    serverPersistedAt: createdAt,
  };
}

function wait(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function generateWithRetry(
  assessment
) {
  let lastError = null;

  for (
    let attempt = 1;
    attempt <= MAX_AI_ATTEMPTS;
    attempt += 1
  ) {
    try {
      const reasoning =
        await generateClinicalReasoning(
          assessment
        );

      const responseValidation =
        validateClinicalReasoningResponse(
          reasoning
        );

      if (!responseValidation.valid) {
        throw new Error(
          `Invalid AI response: ${responseValidation.errors.join(
            " "
          )}`
        );
      }

      return {
        reasoning,
        attempts: attempt,
      };
    } catch (error) {
      lastError = error;

      console.warn(
        `AI provider attempt ${attempt}/${MAX_AI_ATTEMPTS} failed:`,
        error.message
      );

      if (attempt < MAX_AI_ATTEMPTS) {
        await wait(RETRY_DELAY_MS);
      }
    }
  }

  throw (
    lastError ||
    new Error(
      "Clinical reasoning generation failed."
    )
  );
}

function createInitialTrace() {
  return {
    validation: {
      status: "pending",
      durationMs: 0,
    },

    parsing: {
      status: "pending",
      durationMs: 0,
    },

    ruleEngine: {
      status: "pending",
      durationMs: 0,
    },

    aiReview: {
      status: "pending",
      durationMs: 0,
      attempts: 0,
    },

    responseValidation: {
      status: "pending",
      durationMs: 0,
    },

    sanitization: {
      status: "pending",
      durationMs: 0,
    },

    persistence: {
      status: "pending",
      durationMs: 0,
    },

    totalProcessingTimeMs: 0,
  };
}

router.post(
  "/",
  async (req, res, next) => {
    const totalTimer = createTimer();

    const requestId =
      req.context?.requestId || null;

    const assessmentId =
      req.context?.assessmentId ||
      `RCA-${Date.now()}`;

    const createdAt =
      new Date().toISOString();

    const trace =
      createInitialTrace();

    const idempotencyKey = typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey.trim() : "";
    if (idempotencyKey && !validIdempotencyKey(idempotencyKey)) {
      return res.status(400).json({ success: false, requestId, error: "Invalid assessment idempotency key." });
    }
    const idempotencyFingerprint = idempotencyKey ? createAssessmentFingerprint(req.body) : "";
    if (idempotencyKey) {
      const replay = await getIdempotentAssessment({
        key: idempotencyKey, fingerprint: idempotencyFingerprint,
        hospitalId: req.auth.hospitalId, staffId: req.auth.staffId,
      });
      if (replay.status === "match") {
        const replayBody = { ...replay.assessment };
        delete replayBody.idempotency;
        return res.status(200).json({ ...replayBody, idempotencyReplay: true });
      }
      if (replay.status === "conflict") return res.status(409).json({ success: false, requestId, error: "Assessment submission key conflicts with an existing record." });
    }

    console.log("");
    console.log(
      `[${requestId}] Assessment started: ${assessmentId}`
    );

    try {
      /*
        1. Validate request payload
      */
      const validationTimer =
        createTimer();

      const emergencyRequested = req.body?.emergencyInterruption === true;
      const parsedInput = parseAssessment(req.body);
      const preflightSafety = evaluateImmediateCriticalSafety(parsedInput);
      const emergencyHandoff = emergencyRequested && preflightSafety.active
        ? buildEmergencyHandoff({ input: req.body?.emergencyHandoff, safety: preflightSafety, auth: req.auth, createdAt })
        : null;
      const validation = emergencyRequested && preflightSafety.active
        ? validateEmergencyAssessment(req.body)
        : validateAssessment(req.body);

      trace.validation.durationMs =
        roundDuration(
          validationTimer.elapsedMs()
        );

      if (!validation.valid) {
        trace.validation.status =
          "failed";

        trace.totalProcessingTimeMs =
          roundDuration(
            totalTimer.elapsedMs()
          );

        console.warn(
          `[${requestId}] Assessment rejected:`,
          validation.errors
        );

        return res.status(400).json({
          success: false,

          requestId,
          assessmentId,

          error:
            "Invalid patient assessment.",

          validationErrors:
            validation.errors,

          assessmentTrace: trace,

          safetyNotice:
            SAFETY_NOTICE,
        });
      }

      trace.validation.status =
        "passed";

      /*
        2. Parse frontend strings into normalized values
      */
      const parsingTimer =
        createTimer();

      const { patient: resolvedPatient, patientHistory } = await resolvePatientContext(
        parsedInput.patient,
        { hospitalId: req.auth.hospitalId }
      );
      const patient = resolvedPatient;
      const { vitals, symptoms } = parsedInput;

      trace.parsing = {
        status: "completed",

        durationMs:
          roundDuration(
            parsingTimer.elapsedMs()
          ),
      };

      /*
        3. Run deterministic triage
      */
      const ruleTimer =
        createTimer();

      const triageResult =
        calculateTriage(
          vitals,
          symptoms
        );

      trace.ruleEngine = {
        status: "completed",

        durationMs:
          roundDuration(
            ruleTimer.elapsedMs()
          ),

        priority:
          triageResult.priority,

        confidence:
          triageResult.confidence,

        confidenceType:
          triageResult.confidenceType,

        evaluatedRuleCount:
          triageResult.evaluatedRuleCount,

        triggeredRuleIds:
          triageResult.triggeredRules.map(
            (rule) => rule.id
          ),
      };

      const assessment = {
        patient,
        vitals,
        symptoms,
        triageResult,
        patientHistory,
        unmappedFindings: Array.isArray(req.body?.unmappedFindings) ? req.body.unmappedFindings : [],
      };

      console.log(
        `[${requestId}] Priority: ${triageResult.priority}`
      );

      console.log(
        `[${requestId}] Rules: ${
          triageResult.triggeredRules
            .map((rule) => rule.id)
            .join(", ") || "None"
        }`
      );

      let aiAvailable = false;

      let provider =
        "deterministic-fallback";

      let clinicalReasoning;

      let aiMetadata = null;

      /*
        4. Generate and validate AI reasoning
      */
      const aiTimer =
        createTimer();

      try {
        if (emergencyRequested && preflightSafety.active) {
          clinicalReasoning = {
            ...createFallbackReasoning(triageResult, patientHistory),
            summary: preflightSafety.instruction,
            keyConcerns: preflightSafety.rules.map((rule) => rule.reason),
            suggestedQuestions: [],
          };
          trace.aiReview = { status: "skipped-critical-safety", durationMs: 0, attempts: 0 };
          trace.responseValidation = { status: "not-required", durationMs: 0 };
          trace.sanitization = { status: "deterministic", durationMs: 0 };
          provider = "deterministic-critical-safety";
          aiMetadata = { provider, model: null, attempts: 0, sanitized: true };
        } else {
        const {
          reasoning,
          attempts,
        } = await generateWithRetry(
          assessment
        );

        trace.aiReview = {
          status: "completed",

          durationMs:
            roundDuration(
              aiTimer.elapsedMs()
            ),

          attempts,
        };

        trace.responseValidation = {
          status: "passed",
          durationMs: 0,
        };

        const sanitizationTimer =
          createTimer();

        clinicalReasoning =
          sanitizeClinicalReasoning({
            reasoning,
            patient,
            vitals,
            symptoms,
            triageResult,
          });

        trace.sanitization = {
          status: "applied",

          durationMs:
            roundDuration(
              sanitizationTimer.elapsedMs()
            ),
        };

        aiAvailable =
          reasoning?.metadata
            ?.fallbackUsed !== true;
        provider = aiAvailable
          ? reasoning?.metadata
              ?.provider || "unknown"
          : "deterministic-fallback";

        aiMetadata = {
          provider,

          model:
            reasoning?.metadata?.model ||
            null,

          attempts,

          sanitized:
            clinicalReasoning
              ?.metadata
              ?.sanitized === true,

          totalDuration:
            reasoning?.metadata
              ?.totalDuration ??
            null,

          loadDuration:
            reasoning?.metadata
              ?.loadDuration ??
            null,

          promptEvaluationCount:
            reasoning?.metadata
              ?.promptEvaluationCount ??
            null,

          evaluationCount:
            reasoning?.metadata
              ?.evaluationCount ??
            null,
        };
        }
      } catch (error) {
        trace.aiReview = {
          status: "failed",

          durationMs:
            roundDuration(
              aiTimer.elapsedMs()
            ),

          attempts:
            MAX_AI_ATTEMPTS,

          error:
            error.message,
        };

        trace.responseValidation = {
          status:
            "not-completed",

          durationMs: 0,
        };

        clinicalReasoning =
          createFallbackReasoning(
            triageResult,
            patientHistory
          );

        trace.sanitization = {
          status:
            "fallback-used",

          durationMs: 0,
        };

        console.error(
          `[${requestId}] AI providers unavailable:`,
          error.message
        );
      }

      /*
        5. Build the response before persistence
      */
      trace.totalProcessingTimeMs =
        roundDuration(
          totalTimer.elapsedMs()
        );

      const responseBody = {
        success: true,

        requestId,
        assessmentId,
        createdAt,

        hospitalId: req.auth.hospitalId,

        createdByStaffId: req.auth.staffId,

        aiAvailable,
        provider,

        patient,
        vitals,
        symptoms,
        patientHistory,

        emergencyInterruption: emergencyRequested && preflightSafety.active,
        safetyInterrupted: emergencyRequested && preflightSafety.active,
        interruptionReason: emergencyRequested && preflightSafety.active ? "critical_safety_trigger" : null,
        immediateSafety: emergencyRequested && preflightSafety.active ? preflightSafety : null,
        emergencyHandoff,
        initialComplaintContext: sanitizeInitialComplaintContext(req.body?.initialComplaintContext),
        conversation: Array.isArray(req.body?.conversation) ? req.body.conversation : [],
        unmappedFindings: Array.isArray(req.body?.unmappedFindings) ? req.body.unmappedFindings : [],
        conversationMetadata: req.body?.conversationMetadata && typeof req.body.conversationMetadata === "object"
          ? req.body.conversationMetadata
          : null,

        triageResult,

        summary:
          clinicalReasoning.summary,

        keyConcerns:
          clinicalReasoning.keyConcerns,

        suggestedQuestions:
          clinicalReasoning
            .suggestedQuestions,

        historicalContext: clinicalReasoning.historicalContext || [],
        relevantChangesFromPriorAssessments: clinicalReasoning.relevantChangesFromPriorAssessments || [],
        clinicianAttentionPoints: clinicalReasoning.clinicianAttentionPoints || [],

        clinicalReasoning,

        aiMetadata,

        reasoningHistoryMetadata: {
          included: Array.isArray(patientHistory?.completedAssessments) && patientHistory.completedAssessments.length > 0,
          availableCompletedAssessmentCount: Array.isArray(patientHistory?.completedAssessments) ? patientHistory.completedAssessments.length : 0,
          selectedAssessmentCount: Array.isArray(patientHistory?.completedAssessments) ? Math.min(5, patientHistory.completedAssessments.length) : 0,
          maximumAssessmentsSent: 5,
        },

        assessmentTrace: trace,

        safetyNotice:
          SAFETY_NOTICE,
      };

      /*
        6. Persist a finalized audit record

        Important:
        The saved record is built with an explicit
        completed-on-write persistence state so it does
        not incorrectly store "pending".
      */
      const persistenceTimer =
        createTimer();

      try {
        const auditRecord = {
          ...responseBody,

          assessmentTrace: {
            ...trace,

            persistence: {
              status:
                "completed-on-write",

              durationMs: null,
            },
          },

          audit: {
            savedAt:
              new Date().toISOString(),

            source:
              "clinical-reasoning-api",

            storage:
              "local-json",

            requestId,

            assessmentId,

            hospitalId: req.auth.hospitalId,

            staffId: req.auth.staffId,
          },
        };

        const persistenceResult = idempotencyKey
          ? await saveIdempotentAssessment(auditRecord, {
              key: idempotencyKey, fingerprint: idempotencyFingerprint,
              hospitalId: req.auth.hospitalId, staffId: req.auth.staffId,
            })
          : { assessment: await saveAssessment(auditRecord), replay: false };

        if (persistenceResult.replay) {
          const replayBody = { ...persistenceResult.assessment };
          delete replayBody.idempotency;
          return res.status(200).json({ ...replayBody, idempotencyReplay: true });
        }

        trace.persistence = {
          status: "completed",

          durationMs:
            roundDuration(
              persistenceTimer.elapsedMs()
            ),
        };
      } catch (error) {
        if (error?.code === "IDEMPOTENCY_CONFLICT") {
          return res.status(409).json({ success: false, requestId, error: "Assessment submission key conflicts with an existing record." });
        }
        trace.persistence = {
          status: "failed",

          durationMs:
            roundDuration(
              persistenceTimer.elapsedMs()
            ),

          error:
            error.message,
        };

        console.error(
          `[${requestId}] Audit persistence failed:`,
          error.message
        );
      }

      /*
        7. Finalize response timing
      */
      trace.totalProcessingTimeMs =
        roundDuration(
          totalTimer.elapsedMs()
        );

      responseBody.assessmentTrace =
        trace;

      console.log(
        `[${requestId}] Assessment completed in ${trace.totalProcessingTimeMs} ms`
      );

      return res
        .status(200)
        .json(responseBody);
    } catch (error) {
      if (error?.code === "PATIENT_ID_NOT_FOUND") {
        return res.status(400).json({
          success: false,
          requestId,
          assessmentId,
          error: "Selected patient was not found in this hospital.",
        });
      }
      /*
        Unexpected programming or infrastructure errors
        are passed to the centralized error handler.
      */
      console.error(
        `[${requestId}] Unexpected assessment error:`,
        error
      );

      return next(error);
    }
  }
);

export default router;
