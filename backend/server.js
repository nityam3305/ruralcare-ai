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
import ollamaRouter from "./routes/ollama.js";
import queueRouter from "./routes/queue.js";
import statisticsRouter from "./routes/statistics.js";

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
  requireRoles("nurse", "doctor", "hospital_admin"),
  queueRouter
);

app.use(
  "/api/assessments",
  requireAuth,
  requireRoles("nurse", "doctor", "hospital_admin"),
  assessmentRouter
);

app.use(
  "/api/completed-assessments",
  requireAuth,
  requireRoles("doctor", "hospital_admin"),
  completedAssessmentsRouter
);

app.use(
  "/api/statistics",
  requireAuth,
  requireRoles("nurse", "doctor", "hospital_admin"),
  statisticsRouter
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
