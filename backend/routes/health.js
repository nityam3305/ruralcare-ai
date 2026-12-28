import express from "express";
import { requireAuth, requireRoles } from "../middleware/authorization.js";

import {
  APP_CONFIG,
  OLLAMA_CONFIG,
} from "../config/constants.js";

import {
  checkOllamaStatus,
} from "../services/ollamaService.js";

import {
  getAssessmentStatistics,
} from "../services/auditService.js";

import {
  createTimer,
  roundDuration,
} from "../utils/timer.js";

const router = express.Router();

function formatUptime(totalSeconds) {
  const seconds = Math.floor(
    Number(totalSeconds) || 0
  );

  const days = Math.floor(
    seconds / 86400
  );

  const hours = Math.floor(
    (seconds % 86400) / 3600
  );

  const minutes = Math.floor(
    (seconds % 3600) / 60
  );

  const remainingSeconds =
    seconds % 60;

  return {
    seconds,

    formatted: [
      days > 0
        ? `${days}d`
        : null,

      hours > 0 || days > 0
        ? `${hours}h`
        : null,

      minutes > 0 ||
      hours > 0 ||
      days > 0
        ? `${minutes}m`
        : null,

      `${remainingSeconds}s`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function bytesToMegabytes(bytes) {
  return Number(
    (
      Number(bytes || 0) /
      1024 /
      1024
    ).toFixed(2)
  );
}

function getMemoryUsage() {
  const memory =
    process.memoryUsage();

  return {
    residentSetMb:
      bytesToMegabytes(
        memory.rss
      ),

    heapTotalMb:
      bytesToMegabytes(
        memory.heapTotal
      ),

    heapUsedMb:
      bytesToMegabytes(
        memory.heapUsed
      ),

    externalMb:
      bytesToMegabytes(
        memory.external
      ),
  };
}

/*
  GET /api/health

  Checks:

  - Express backend
  - Ollama connectivity
  - Configured model availability
  - Ollama request latency
  - Process uptime
  - Backend memory usage
  - Assessment statistics
*/
// Public liveness probes must not disclose infrastructure or patient statistics.
router.get("/", (req, res) => res.status(200).json({ success: true, status: "healthy" }));

router.get("/details", requireAuth, requireRoles("hospital-admin"), async (req, res) => {
  const totalTimer =
    createTimer();

  const requestId =
    req.context?.requestId || null;

  const uptime =
    formatUptime(
      process.uptime()
    );

  const memory =
    getMemoryUsage();

  let ollama = {
    online: false,

    configuredModel:
      OLLAMA_CONFIG.model,

    modelAvailable: false,

    availableModels: [],

    latencyMs: null,

    error: null,
  };

  let backendStatus =
    "healthy";

  /*
    Check Ollama separately so the
    backend can remain available even
    when local AI is offline.
  */
  const ollamaTimer =
    createTimer();

  try {
    const ollamaResult =
      await checkOllamaStatus();

    ollama = {
      ...ollamaResult,

      latencyMs:
        roundDuration(
          ollamaTimer.elapsedMs()
        ),

      error: null,
    };

    if (
      !ollamaResult.modelAvailable
    ) {
      backendStatus =
        "degraded";
    }
  } catch (error) {
    backendStatus =
      "degraded";

    ollama = {
      online: false,

      url:
        OLLAMA_CONFIG.url,

      configuredModel:
        OLLAMA_CONFIG.model,

      modelAvailable: false,

      availableModels: [],

      latencyMs:
        roundDuration(
          ollamaTimer.elapsedMs()
        ),

      error:
        error.message,
    };
  }

  /*
    Load lightweight assessment
    statistics for monitoring.
  */
  let assessmentStatistics = null;

  try {
    assessmentStatistics =
      await getAssessmentStatistics({ hospitalId: req.auth.hospitalId });
  } catch (error) {
    backendStatus =
      "degraded";

    assessmentStatistics = {
      available: false,
      error: error.message,
    };
  }

  const responseTimeMs =
    roundDuration(
      totalTimer.elapsedMs()
    );

  const responseBody = {
    success:
      backendStatus === "healthy",

    status:
      backendStatus,

    requestId,

    application: {
      name:
        APP_CONFIG.name,

      version:
        APP_CONFIG.version,

      environment:
        process.env.NODE_ENV ||
        "development",
    },

    backend: {
      online: true,

      ruleEngineReady: true,

      persistenceReady:
        assessmentStatistics?.available !==
        false,

      nodeVersion:
        process.version,

      platform:
        process.platform,

      architecture:
        process.arch,

      processId:
        process.pid,

      uptime,

      memory,
    },

    ollama,

    assessments:
      assessmentStatistics,

    connectivity: {
      internetRequired:
        false,

      localAI:
        ollama.online,

      offlineTriageAvailable:
        true,

      offlineClinicalReasoningAvailable:
        ollama.online &&
        ollama.modelAvailable,
    },

    performance: {
      healthCheckResponseTimeMs:
        responseTimeMs,

      ollamaLatencyMs:
        ollama.latencyMs,
    },

    timestamp:
      new Date().toISOString(),
  };

  /*
    Return 200 even when Ollama is
    offline because the backend and
    deterministic triage engine are
    still functional.

    The frontend can use "status":
    "degraded" to show an AI warning.
  */
  return res
    .status(200)
    .json(responseBody);
});

export default router;
