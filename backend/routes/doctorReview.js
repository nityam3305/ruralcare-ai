import express from "express";

import {
  getAssessmentById,
  saveCompletedDoctorReview,
} from "../services/auditService.js";

import {
  PRIORITIES,
  SAFETY_NOTICE,
} from "../config/constants.js";

const router = express.Router();

const VALID_PRIORITIES = new Set(
  Object.values(PRIORITIES)
);

const VALID_DISPOSITIONS = new Set([
  "Home Care",
  "Observation",
  "Admit",
  "Referral",
  "Emergency Transfer",
]);

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function validateOptionalString(
  value,
  fieldName,
  maximumLength,
  errors
) {
  if (
    value !== undefined &&
    typeof value !== "string"
  ) {
    errors.push(
      `${fieldName} must be a string.`
    );

    return;
  }

  if (
    cleanString(value).length >
    maximumLength
  ) {
    errors.push(
      `${fieldName} must not exceed ${maximumLength} characters.`
    );
  }
}

function validateDoctorReview(body) {
  const errors = [];

  const assessmentId = cleanString(
    body?.assessmentId
  );

  const doctorReview = body?.doctorReview;

  if (!assessmentId) {
    errors.push(
      "Assessment ID is required."
    );
  }

  if (
    !doctorReview ||
    typeof doctorReview !== "object" ||
    Array.isArray(doctorReview)
  ) {
    errors.push(
      "Doctor review information is required."
    );

    return {
      valid: false,
      errors,
    };
  }

  const decision = cleanString(
    doctorReview.priorityDecision
  ).toLowerCase();

  if (
    decision !== "accepted" &&
    decision !== "overridden"
  ) {
    errors.push(
      "Priority decision must be accepted or overridden."
    );
  }

  const finalPriority = cleanString(
    doctorReview.finalPriority
  );

  if (
    finalPriority &&
    !VALID_PRIORITIES.has(
      finalPriority
    )
  ) {
    errors.push(
      "Final priority must be Low, Moderate, Urgent, or Critical."
    );
  }

  if (
    decision === "overridden" &&
    !cleanString(
      doctorReview.overrideReason
    )
  ) {
    errors.push(
      "An override reason is required when changing priority."
    );
  }

  const disposition = cleanString(
    doctorReview.disposition
  );

  if (
    !VALID_DISPOSITIONS.has(
      disposition
    )
  ) {
    errors.push(
      "A valid patient disposition is required."
    );
  }

  if (
    cleanString(
      doctorReview.notes
    ).length > 5000
  ) {
    errors.push(
      "Doctor notes must not exceed 5000 characters."
    );
  }

  validateOptionalString(
    doctorReview.diagnosis,
    "Diagnosis",
    1000,
    errors
  );

  validateOptionalString(
    doctorReview.treatmentPlan,
    "Treatment plan",
    5000,
    errors
  );

  validateOptionalString(
    doctorReview.doctorNotes,
    "Doctor notes",
    5000,
    errors
  );

  return {
    valid: errors.length === 0,
    errors,
  };
}

/*
  POST /api/doctor-review

  Saves the doctor's final review and
  updates the existing assessment.
*/
router.post(
  "/",
  async (req, res, next) => {
    try {
      const validation =
        validateDoctorReview(
          req.body
        );

      if (!validation.valid) {
        return res
          .status(400)
          .json({
            success: false,

            requestId:
              req.context?.requestId ||
              null,

            error:
              "Invalid doctor review.",

            validationErrors:
              validation.errors,

            safetyNotice:
              SAFETY_NOTICE,
          });
      }

      const assessmentId =
        cleanString(
          req.body.assessmentId
        );

      const existingAssessment =
        await getAssessmentById(
          assessmentId,
          { hospitalId: req.auth.hospitalId }
        );

      if (!existingAssessment) {
        return res
          .status(404)
          .json({
            success: false,

            requestId:
              req.context?.requestId ||
              null,

            error:
              "Assessment not found.",
          });
      }

      if (
        existingAssessment.workflowStatus === "completed" ||
        existingAssessment.doctorReview?.reviewStatus === "completed"
      ) {
        return res.status(409).json({
          success: false,
          requestId: req.context?.requestId || null,
          error: "This assessment already has a completed doctor review.",
        });
      }

      const input =
        req.body.doctorReview;

      const originalPriority =
        existingAssessment
          ?.triageResult
          ?.priority || "Low";

      const priorityDecision =
        cleanString(
          input.priorityDecision
        ).toLowerCase();

      const finalPriority =
        priorityDecision ===
        "overridden"
          ? cleanString(
              input.finalPriority
            )
          : originalPriority;

      const reviewedAt =
        new Date().toISOString();

      const doctorReview = {
        doctorName:
          req.auth.displayName,

        doctorRegistrationId:
          req.auth.staffId,

        doctorStaffId:
          req.auth.staffId,

        hospitalId:
          req.auth.hospitalId,

        aiSupportReviewed:
          input.aiSupportReviewed ===
          true,

        priorityDecision,

        originalPriority,

        finalPriority,

        overrideReason:
          priorityDecision ===
          "overridden"
            ? cleanString(
                input.overrideReason
              )
            : "",

        notes:
          cleanString(
            input.notes
          ),

        diagnosis:
          cleanString(
            input.diagnosis
          ),

        treatmentPlan:
          cleanString(
            input.treatmentPlan
          ),

        doctorNotes:
          cleanString(
            input.doctorNotes
          ),

        disposition:
          cleanString(
            input.disposition
          ),

        reviewedAt,

        reviewStatus:
          "completed",
      };

      const updatedAssessment = {
        ...existingAssessment,

        hospitalId:
          req.auth.hospitalId,

        doctorReview,

        workflowStatus:
          "completed",

        completedAt:
          reviewedAt,

        finalClinicalPriority:
          finalPriority,

        audit: {
          ...existingAssessment.audit,

          lastUpdatedAt:
            reviewedAt,

          lastUpdatedBy:
            req.auth.staffId,

          doctorReviewRequestId:
            req.context?.requestId ||
            null,
        },
      };

      await saveCompletedDoctorReview(
        updatedAssessment
      );

      return res
        .status(200)
        .json({
          success: true,

          requestId:
            req.context?.requestId ||
            null,

          assessmentId,

          workflowStatus:
            "completed",

          originalPriority,

          finalPriority,

          doctorReview,

          assessment:
            updatedAssessment,

          safetyNotice:
            SAFETY_NOTICE,
        });
    } catch (error) {
      if (error?.code === "ASSESSMENT_ALREADY_COMPLETED") {
        return res.status(409).json({
          success: false,
          requestId: req.context?.requestId || null,
          error: "This assessment already has a completed doctor review.",
        });
      }
      next(error);
    }
  }
);

export default router;
