const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();

const PORT = process.env.PORT || 5000;

// -----------------------------------------
// MIDDLEWARE
// -----------------------------------------

app.use(
  cors({
    origin: "http://localhost:5173",
  })
);

app.use(express.json());

// -----------------------------------------
// HEALTH CHECK
// -----------------------------------------

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Rural AI Triage backend is running.",
  });
});

// -----------------------------------------
// CLINICAL REASONING ENDPOINT
// -----------------------------------------

app.post("/api/clinical-reasoning", (req, res) => {
  try {
    const {
      patient = {},
      symptoms = [],
      vitals = {},
      triageResult = {},
    } = req.body;

    console.log("Clinical reasoning request received:");

    console.log({
      patient,
      symptoms,
      vitals,
      triageResult,
    });

    // -----------------------------------------
    // TEMPORARY RESPONSE
    // -----------------------------------------
    // This will later be replaced with the
    // actual free AI model.
    //
    // IMPORTANT:
    // The AI will NOT determine or override
    // the deterministic triage priority.
    // -----------------------------------------

    const reasoning = {
      summary:
        "Clinical reasoning service received the patient assessment successfully.",

      keyConcerns: [
        "Patient data was received by the backend.",
        "Vitals were received successfully.",
        "Structured symptoms were received successfully.",
      ],

      suggestedQuestions: [
        "Confirm the onset and progression of the reported symptoms.",
        "Review the patient's vital signs and current clinical condition.",
      ],
    };

    res.json({
      success: true,

      // Priority comes from the deterministic
      // safety rules and is preserved.
      priority: triageResult.priority || "Unknown",

      reasoning,
    });
  } catch (error) {
    console.error(
      "Clinical reasoning error:",
      error
    );

    res.status(500).json({
      success: false,
      message:
        "Failed to process clinical reasoning request.",
    });
  }
});

// -----------------------------------------
// START SERVER
// -----------------------------------------

app.listen(PORT, () => {
  console.log(
    `Rural AI Triage backend running on http://localhost:${PORT}`
  );
});