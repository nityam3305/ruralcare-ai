import express from "express";

import {
  OLLAMA_CONFIG,
} from "../config/constants.js";

import {
  checkOllamaStatus,
  generateClinicalReasoning,
} from "../services/ollamaService.js";

import {
  roundDuration,
  createTimer,
} from "../utils/timer.js";

const router = express.Router();

/*
--------------------------------------------------------
GET /api/ollama
--------------------------------------------------------
Returns current Ollama status
--------------------------------------------------------
*/

router.get("/", async (req, res) => {

  const timer = createTimer();

  try {

    const status =
      await checkOllamaStatus();

    return res.json({

      success: true,

      requestId:
        req.context?.requestId || null,

      provider: "ollama",

      configuredModel:
        OLLAMA_CONFIG.model,

      latencyMs:
        roundDuration(
          timer.elapsedMs()
        ),

      ...status,

      timestamp:
        new Date().toISOString()

    });

  } catch (error) {

    return res.status(500).json({

      success: false,

      requestId:
        req.context?.requestId || null,

      provider: "ollama",

      configuredModel:
        OLLAMA_CONFIG.model,

      latencyMs:
        roundDuration(
          timer.elapsedMs()
        ),

      error:
        error.message,

      timestamp:
        new Date().toISOString()

    });

  }

});


/*
--------------------------------------------------------
POST /api/ollama/test
--------------------------------------------------------
Runs a tiny generation to verify
that the model actually works.
--------------------------------------------------------
*/

router.post("/test", async (req, res) => {

  const timer = createTimer();

  try {

    const response =
      await generateClinicalReasoning({

        patient: {

          patientName: "Demo",

          age: 30,

          gender: "Male",

          language: "English"

        },

        vitals: {

          temperature: 37,

          oxygen: 98,

          heartRate: 80,

          respiratoryRate: 18,

          systolic: 120,

          diastolic: 80

        },

        symptoms: [

          {

            name: "Headache",

            confidence:
              "95%"

          }

        ],

        triageResult: {

          priority: "Routine",

          reasons: [

            "No urgent safety rule triggered."

          ]

        }

      });

    return res.json({

      success: true,

      requestId:
        req.context?.requestId || null,

      provider: "ollama",

      model:
        response?.metadata?.model ||
        OLLAMA_CONFIG.model,

      latencyMs:
        roundDuration(
          timer.elapsedMs()
        ),

      promptEvaluationCount:
        response?.metadata?.promptEvaluationCount ??
        null,

      evaluationCount:
        response?.metadata?.evaluationCount ??
        null,

      totalDuration:
        response?.metadata?.totalDuration ??
        null,

      preview:
        response.summary,

      timestamp:
        new Date().toISOString()

    });

  }

  catch(error){

    return res.status(500).json({

      success:false,

      requestId:
        req.context?.requestId || null,

      provider:"ollama",

      latencyMs:
        roundDuration(
          timer.elapsedMs()
        ),

      error:error.message,

      timestamp:
        new Date().toISOString()

    });

  }

});

export default router;