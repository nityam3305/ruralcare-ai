import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

import {
  APP_CONFIG,
  SERVER_CONFIG,
} from "./config/constants.js";

import clinicalRouter from "./routes/clinical.js";
import healthRouter from "./routes/health.js";
import ollamaRouter from "./routes/ollama.js";
import assessmentRouter from "./routes/assessments.js";
import statisticsRouter from "./routes/statistics.js";
import doctorReviewRouter from "./routes/doctorReview.js";
import queueRouter from "./routes/queue.js";

import {
  errorHandler,
  notFoundHandler,
} from "./middleware/errorHandler.js";

import {
  requestContext,
} from "./middleware/requestContext.js";

const app = express();

app.disable("x-powered-by");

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
    ],

    exposedHeaders: [
      "X-Request-ID",
    ],
  })
);

app.use(
  express.json({
    limit: "1mb",
  })
);

app.use(requestContext);

app.get("/", (req, res) => {
  return res
    .status(200)
    .json({
      success: true,

      requestId:
        req.context?.requestId ||
        null,

      application: {
        name: APP_CONFIG.name,
        version: APP_CONFIG.version,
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

        clinicalReasoning:
          "/api/clinical-reasoning",

        doctorReview:
          "/api/doctor-review",

        assessments:
          "/api/assessments",

        statistics:
          "/api/statistics",
      },
    });
});

app.use(
  "/api/health",
  healthRouter
);

app.use(
  "/api/ollama",
  ollamaRouter
);

app.use(
  "/api/clinical-reasoning",
  clinicalRouter
);

app.use(
  "/api/doctor-review",
  doctorReviewRouter
);

app.use(
  "/api/assessments",
  assessmentRouter
);

app.use(
  "/api/statistics",
  statisticsRouter
);

app.use(notFoundHandler);
app.use(errorHandler);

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
      `Doctor review: http://localhost:${SERVER_CONFIG.port}/api/doctor-review`
    );

    console.log(
      `Assessments: http://localhost:${SERVER_CONFIG.port}/api/assessments`
    );
  }
);