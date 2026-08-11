import express from "express";

import {
  getAssessments,
} from "../services/auditService.js";

const router = express.Router();

const PRIORITY_ORDER = {
  Critical: 4,
  Urgent: 3,
  Moderate: 2,
  Low: 1,
};

function getTimestamp(record) {
  const value =
    record?.createdAt ||
    record?.audit?.savedAt ||
    0;

  const timestamp =
    new Date(value).getTime();

  return Number.isFinite(timestamp)
    ? timestamp
    : 0;
}

function getQueueStatus(record) {
  if (
    record?.workflowStatus ===
    "completed"
  ) {
    return "Completed";
  }

  if (
    record?.doctorReview
      ?.reviewStatus === "completed"
  ) {
    return "Completed";
  }

  return "Awaiting Doctor Review";
}

function getPrimaryReason(record) {
  const finalPriority =
    record?.finalClinicalPriority;

  const triageReasons =
    record?.triageResult?.reasons;

  if (
    Array.isArray(triageReasons) &&
    triageReasons.length > 0
  ) {
    return triageReasons[0];
  }

  return finalPriority
    ? `Final priority: ${finalPriority}.`
    : "Assessment requires review.";
}

function buildQueueItem(
  record,
  position
) {
  const deterministicPriority =
    record?.triageResult?.priority ||
    "Low";

  const finalPriority =
    record?.finalClinicalPriority ||
    deterministicPriority;

  return {
    queuePosition: position,

    assessmentId:
      record?.assessmentId || null,

    patient: {
      patientName:
        record?.patient
          ?.patientName ||
        "Unknown Patient",

      age:
        record?.patient?.age ??
        null,

      gender:
        record?.patient
          ?.gender || "",

      language:
        record?.patient
          ?.language ||
        "Unknown",
    },

    deterministicPriority,

    finalPriority,

    priority:
      finalPriority,

    status:
      getQueueStatus(record),

    primaryReason:
      getPrimaryReason(record),

    triggeredRuleIds:
      Array.isArray(
        record?.triageResult
          ?.triggeredRules
      )
        ? record.triageResult.triggeredRules.map(
            (rule) =>
              typeof rule === "string"
                ? rule
                : rule?.id
          ).filter(Boolean)
        : [],

    vitals: {
      oxygen:
        record?.vitals?.oxygen ??
        null,

      temperature:
        record?.vitals
          ?.temperature ??
        null,

      heartRate:
        record?.vitals
          ?.heartRate ??
        null,

      respiratoryRate:
        record?.vitals
          ?.respiratoryRate ??
        null,
    },

    aiAvailable:
      record?.aiAvailable === true,

    createdAt:
      record?.createdAt || null,

    completedAt:
      record?.completedAt || null,

    disposition:
      record?.doctorReview
        ?.disposition || null,
  };
}

/*
  GET /api/queue

  Optional query parameters:

  ?includeCompleted=true
  ?limit=100
*/
router.get(
  "/",
  async (req, res, next) => {
    try {
      const includeCompleted =
        String(
          req.query.includeCompleted
        ).toLowerCase() === "true";

      const requestedLimit =
        Number(req.query.limit);

      const limit =
        Number.isFinite(
          requestedLimit
        ) &&
        requestedLimit > 0
          ? Math.min(
              Math.floor(
                requestedLimit
              ),
              500
            )
          : 100;

      const assessments =
        await getAssessments({
          limit: 500,
          hospitalId: req.auth.hospitalId,
        });

      const filtered =
        includeCompleted
          ? assessments
          : assessments.filter(
              (record) =>
                getQueueStatus(
                  record
                ) !== "Completed"
            );

      /*
        Queue ordering:

        1. Higher clinical priority first
        2. Older assessment first within
           the same priority
      */
      const sorted = filtered.sort(
        (first, second) => {
          const firstPriority =
            first
              ?.finalClinicalPriority ||
            first?.triageResult
              ?.priority ||
            "Low";

          const secondPriority =
            second
              ?.finalClinicalPriority ||
            second?.triageResult
              ?.priority ||
            "Low";

          const priorityDifference =
            (PRIORITY_ORDER[
              secondPriority
            ] || 0) -
            (PRIORITY_ORDER[
              firstPriority
            ] || 0);

          if (
            priorityDifference !== 0
          ) {
            return priorityDifference;
          }

          return (
            getTimestamp(first) -
            getTimestamp(second)
          );
        }
      );

      const queue = sorted
        .slice(0, limit)
        .map(
          (record, index) =>
            buildQueueItem(
              record,
              index + 1
            )
        );

      const counts = {
        Critical: 0,
        Urgent: 0,
        Moderate: 0,
        Low: 0,
      };

      for (const item of queue) {
        if (
          Object.prototype.hasOwnProperty.call(
            counts,
            item.priority
          )
        ) {
          counts[
            item.priority
          ] += 1;
        }
      }

      return res
        .status(200)
        .json({
          success: true,

          requestId:
            req.context
              ?.requestId || null,

          count:
            queue.length,

          counts,

          ordering: {
            primary:
              "clinical-priority-descending",

            secondary:
              "assessment-time-ascending",

            aiInfluence:
              "none",
          },

          queue,

          generatedAt:
            new Date().toISOString(),
        });
    } catch (error) {
      next(error);
    }
  }
);

/*
  GET /api/queue/:assessmentId/explanation

  Explains why a patient holds their
  current queue position.
*/
router.get(
  "/:assessmentId/explanation",
  async (req, res, next) => {
    try {
      const assessmentId =
        String(
          req.params.assessmentId ||
          ""
        ).trim();

      const assessments =
        await getAssessments({
          limit: 500,
          hospitalId: req.auth.hospitalId,
        });

      const activeRecords =
        assessments
          .filter(
            (record) =>
              getQueueStatus(
                record
              ) !== "Completed"
          )
          .sort(
            (first, second) => {
              const firstPriority =
                first
                  ?.finalClinicalPriority ||
                first?.triageResult
                  ?.priority ||
                "Low";

              const secondPriority =
                second
                  ?.finalClinicalPriority ||
                second?.triageResult
                  ?.priority ||
                "Low";

              const priorityDifference =
                (PRIORITY_ORDER[
                  secondPriority
                ] || 0) -
                (PRIORITY_ORDER[
                  firstPriority
                ] || 0);

              if (
                priorityDifference !==
                0
              ) {
                return priorityDifference;
              }

              return (
                getTimestamp(first) -
                getTimestamp(second)
              );
            }
          );

      const index =
        activeRecords.findIndex(
          (record) =>
            record.assessmentId ===
            assessmentId
        );

      if (index === -1) {
        return res
          .status(404)
          .json({
            success: false,

            requestId:
              req.context
                ?.requestId || null,

            error:
              "Active queue assessment not found.",
          });
      }

      const record =
        activeRecords[index];

      const priority =
        record
          ?.finalClinicalPriority ||
        record?.triageResult
          ?.priority ||
        "Low";

      const triggeredRules =
        Array.isArray(
          record?.triageResult
            ?.triggeredRules
        )
          ? record.triageResult
              .triggeredRules
          : [];

      return res
        .status(200)
        .json({
          success: true,

          requestId:
            req.context
              ?.requestId || null,

          assessmentId,

          queuePosition:
            index + 1,

          priority,

          explanation: {
            prioritySource:
              record
                ?.doctorReview
                ?.priorityDecision ===
              "overridden"
                ? "Doctor override"
                : "Deterministic rule engine",

            aiInfluence:
              "None",

            primaryReason:
              getPrimaryReason(
                record
              ),

            triggeredRules:
              triggeredRules.map(
                (rule) =>
                  typeof rule ===
                  "string"
                    ? {
                        id: rule,
                      }
                    : {
                        id:
                          rule?.id ||
                          null,

                        title:
                          rule?.title ||
                          null,

                        observedValue:
                          rule
                            ?.observedValue ??
                          null,

                        unit:
                          rule?.unit ||
                          null,

                        operator:
                          rule
                            ?.operator ||
                          null,

                        threshold:
                          rule
                            ?.threshold ??
                          null,

                        reason:
                          rule?.reason ||
                          null,

                        priority:
                          rule
                            ?.priority ||
                          null,
                      }
              ),

            queueLogic:
              "Higher-priority patients are placed first. Patients with the same priority are ordered by arrival time.",

            finalClinicalPriority:
              record
                ?.finalClinicalPriority ||
              null,

            doctorOverride:
              record
                ?.doctorReview
                ?.priorityDecision ===
              "overridden",
          },

          generatedAt:
            new Date().toISOString(),
        });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
