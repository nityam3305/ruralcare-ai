import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

import { calculateTriage } from "./services/triageEngine.js";

import {
  checkOllamaStatus,
  generateClinicalReasoning,
} from "./services/ollamaService.js";

import {
  createFallbackReasoning,
  sanitizeClinicalResponse,
} from "./utils/clinicalResponse.js";

import { validateAssessment } from "./utils/validateAssessment.js";

const app = express();

const PORT = process.env.PORT || 5000;

app.use(
  cors({
    origin: true,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  })
);

app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Rural Care AI backend is running.",
  });
});

app.get("/api/health", async (req, res) => {
  try {
    const ollama = await checkOllamaStatus();

    return res.json({
      status: "ok",
      backend: "online",
      ollama,
    });
  } catch (error) {
    return res.status(503).json({
      status: "degraded",
      backend: "online",

      ollama: {
        online: false,
        error: error.message,
      },
    });
  }
});

app.post(
  "/api/clinical-reasoning",
  async (req, res) => {
    const validation = validateAssessment(req.body);

    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        aiAvailable: false,
        error: "Invalid patient assessment.",
        validationErrors: validation.errors,
      });
    }

    const {
      patient = {},
      symptoms = [],
      vitals = {},
      triageResult: frontendTriageResult,
    } = req.body;

    const calculatedTriageResult = calculateTriage(
      vitals,
      symptoms
    );

    const assessment = {
      patient,
      symptoms,
      vitals,
      triageResult: calculatedTriageResult,
    };

    console.log(
      `[${new Date().toISOString()}] Assessment received for ${
        patient.patientName || "Unknown patient"
      }`
    );

    console.log({
      patient,
      symptoms,
      vitals,
      backendTriage: calculatedTriageResult,
      frontendTriage: frontendTriageResult || null,
    });

    try {
      const rawReasoning =
        await generateClinicalReasoning(assessment);

      const clinicalReasoning =
        sanitizeClinicalResponse({
          reasoning: rawReasoning,
          vitals,
          triageResult: calculatedTriageResult,
        });

      console.log(
        "Clinical reasoning generated successfully."
      );

      return res.json({
        success: true,
        aiAvailable: true,
        provider: "ollama",

        // Old frontend-compatible fields
        summary: clinicalReasoning.summary,
        keyConcerns: clinicalReasoning.keyConcerns,
        suggestedQuestions:
          clinicalReasoning.suggestedQuestions,

        // New nested structure
        clinicalReasoning,

        // Backend-authoritative triage result
        triageResult: calculatedTriageResult,

        safetyNotice:
          "This is a triage-support tool and not a diagnosis. A qualified healthcare professional must make the final clinical decision.",
      });
    } catch (error) {
      console.error(
        "Ollama clinical reasoning failed:",
        error.message
      );

      const fallbackReasoning =
        createFallbackReasoning(
          calculatedTriageResult
        );

      return res.json({
        success: true,
        aiAvailable: false,
        provider: "deterministic-fallback",

        // Old frontend-compatible fields
        summary: fallbackReasoning.summary,
        keyConcerns: fallbackReasoning.keyConcerns,
        suggestedQuestions:
          fallbackReasoning.suggestedQuestions,

        // New nested structure
        clinicalReasoning: fallbackReasoning,

        triageResult: calculatedTriageResult,

        safetyNotice:
          "Local AI reasoning is unavailable. The deterministic triage result remains active and requires professional review.",
      });
    }
  }
);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use((error, req, res, next) => {
  console.error("Unexpected backend error:", error);

  res.status(500).json({
    success: false,
    error: "An unexpected backend error occurred.",
  });
});

app.listen(PORT, () => {
  console.log(
    `Rural Care AI backend running at http://localhost:${PORT}`
  );

  console.log(
    `Health check: http://localhost:${PORT}/api/health`
  );
});