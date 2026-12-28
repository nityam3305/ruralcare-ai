import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

import {
  APP_CONFIG,
  SERVER_CONFIG,
} from "./config/constants.js";

import assessmentRouter from "./routes/assessments.js";
import authRouter from "./routes/auth.js";
import clinicalRouter from "./routes/clinical.js";
import completedAssessmentsRouter from "./routes/completedAssessments.js";
import conversationRouter from "./routes/conversation.js";
import doctorReviewRouter from "./routes/doctorReview.js";
import healthRouter from "./routes/health.js";
import hospitalAdminRouter from "./routes/hospitalAdmin.js";
import ollamaRouter from "./routes/ollama.js";
import patientsRouter from "./routes/patients.js";
import queueRouter from "./routes/queue.js";
import statisticsRouter from "./routes/statistics.js";
import transcriptionRouter from "./routes/transcription.js";
import careOrdersRouter from "./routes/careOrders.js";

import {
  errorHandler,
  notFoundHandler,
} from "./middleware/errorHandler.js";

import {
  requestContext,
} from "./middleware/requestContext.js";
import { requireAuth, requireRoles } from "./middleware/authorization.js";
import { assertProductionAuthenticationConfiguration } from "./services/authService.js";

const app = express();

app.disable(
  "x-powered-by"
);

app.use(
  cors({
    origin: [
      SERVER_CONFIG.frontendUrl,
      "http://127.0.0.1:5173",
      "http://localhost:5173",
    ],

    methods: [
      "GET",
      "POST",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "X-Request-ID",
      "Authorization",
      "X-Patient-Language",
      "X-Audio-Duration-Seconds",
    ],

    exposedHeaders: [
      "X-Request-ID",
    ],
  })
);

app.use(
  express.json({
    limit: "2mb",
  })
);

app.use(
  requestContext
);

app.get(
  "/",
  (req, res) => {
    return res
      .status(200)
      .json({
        success: true,

        requestId:
          req.context
            ?.requestId ||
          null,

        application: {
          name:
            APP_CONFIG.name,

          version:
            APP_CONFIG.version,
        },

        message:
          "Rural Care AI backend is running.",

        endpoints: {
          health:
            "/api/health",

          ollamaStatus:
            "/api/ollama",

          ollamaTest:
            "/api/ollama/test",

          conversation:
            "/api/conversation/turn",

          clinicalReasoning:
            "/api/clinical-reasoning",

          doctorReview:
            "/api/doctor-review",

          queue:
            "/api/queue",

          assessments:
            "/api/assessments",

          statistics:
            "/api/statistics",
        },
      });
  }
);

app.use(
  "/api/health",
  healthRouter
);

app.use(
  "/api/ollama",
  requireAuth,
  requireRoles("hospital-admin"),
  ollamaRouter
);

app.use(
  "/api/auth",
  authRouter
);

app.use(
  "/api/conversation",
  requireAuth,
  requireRoles("nurse"),
  conversationRouter
);

app.use("/api/care-orders", requireAuth, requireRoles("nurse", "doctor", "hospital-admin"), careOrdersRouter);

app.use(
  "/api/transcription",
  requireAuth,
  requireRoles("nurse"),
  transcriptionRouter
);

app.use(
  "/api/clinical-reasoning",
  requireAuth,
  requireRoles("nurse"),
  clinicalRouter
);

app.use(
  "/api/doctor-review",
  requireAuth,
  requireRoles("doctor"),
  doctorReviewRouter
);

app.use(
  "/api/queue",
  requireAuth,
  requireRoles("nurse", "doctor", "hospital-admin"),
  queueRouter
);

app.use(
  "/api/assessments",
  requireAuth,
  requireRoles("nurse", "doctor", "hospital-admin"),
  assessmentRouter
);

app.use(
  "/api/completed-assessments",
  requireAuth,
  requireRoles("doctor", "hospital-admin"),
  completedAssessmentsRouter
);

app.use(
  "/api/patients",
  requireAuth,
  requireRoles("nurse", "doctor", "hospital-admin"),
  patientsRouter
);

app.use(
  "/api/statistics",
  requireAuth,
  requireRoles("nurse", "doctor", "hospital-admin"),
  statisticsRouter
);

app.use(
  "/api/hospital-admin",
  requireAuth,
  requireRoles("hospital-admin"),
  hospitalAdminRouter
);

app.use(
  notFoundHandler
);

app.use(
  errorHandler
);

export { app };

if (process.env.RURALCARE_DISABLE_SERVER_LISTEN !== "true") {
  assertProductionAuthenticationConfiguration();
  app.listen(
  SERVER_CONFIG.port,
  () => {
    console.log("");
    console.log(
      `${APP_CONFIG.name} backend started`
    );

    console.log(
      `Backend: http://localhost:${SERVER_CONFIG.port}`
    );

    console.log(
      `Health: http://localhost:${SERVER_CONFIG.port}/api/health`
    );

    console.log(
      `Conversation: http://localhost:${SERVER_CONFIG.port}/api/conversation/turn`
    );

    console.log(
      `Clinical reasoning: http://localhost:${SERVER_CONFIG.port}/api/clinical-reasoning`
    );

    console.log(
      `Doctor review: http://localhost:${SERVER_CONFIG.port}/api/doctor-review`
    );

    console.log(
      `Queue: http://localhost:${SERVER_CONFIG.port}/api/queue`
    );

    console.log(
      `Assessments: http://localhost:${SERVER_CONFIG.port}/api/assessments`
    );

    console.log(
      `Statistics: http://localhost:${SERVER_CONFIG.port}/api/statistics`
    );
  }
  );
}
