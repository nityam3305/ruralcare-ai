import React, {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  useLocation,
  useNavigate,
} from "react-router-dom";

export default function TriageResult({
  assessmentData: assessmentDataProp,
  onNavigateToDashboard,
}) {
  const location = useLocation();
  const navigate = useNavigate();

  const [reasoning, setReasoning] =
    useState(null);

  const [backendTriageResult, setBackendTriageResult] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const hasFetchedRef = useRef(false);

  /*
    Support both possible data sources:

    1. assessmentData passed as a component prop
    2. React Router navigation state
  */
  const assessmentData =
    assessmentDataProp ||
    location.state?.assessmentData ||
    location.state ||
    {};

  const patient =
    assessmentData.patient || {};

  const vitals =
    assessmentData.vitals || {};

  const symptoms = Array.isArray(
    assessmentData.symptoms
  )
    ? assessmentData.symptoms
    : [];

  const frontendTriageResult =
    assessmentData.triageResult || null;

  const finalTriageResult =
    backendTriageResult ||
    frontendTriageResult || {
      priority: "Routine",
      reasons: [
        "No triage result was available.",
      ],
    };

  useEffect(() => {
    if (hasFetchedRef.current) {
      return;
    }

    /*
      Do not call the backend until the required
      assessment data is actually available.
    */
    if (
      !patient ||
      Object.keys(patient).length === 0 ||
      !vitals ||
      Object.keys(vitals).length === 0
    ) {
      setLoading(false);

      setError(
        "Patient assessment data was not received by the triage page."
      );

      console.error(
        "Missing TriageResult assessment data:",
        assessmentData
      );

      return;
    }

    hasFetchedRef.current = true;

    async function fetchClinicalReasoning() {
      setLoading(true);
      setError("");

      try {
        const requestBody = {
          patient,
          vitals,
          symptoms,
          triageResult:
            frontendTriageResult,
        };

        console.log(
          "Sending clinical assessment:",
          requestBody
        );

        const response = await fetch(
          "http://localhost:5000/api/clinical-reasoning",
          {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",
            },

            body: JSON.stringify(
              requestBody
            ),
          }
        );

        const data = await response.json();

        if (!response.ok) {
          const validationMessage =
            Array.isArray(
              data.validationErrors
            )
              ? data.validationErrors.join(
                  " "
                )
              : "";

          throw new Error(
            validationMessage ||
              data.error ||
              `Request failed with status ${response.status}.`
          );
        }

        /*
          The backend returns both:

          data.summary
          data.keyConcerns
          data.suggestedQuestions

          and:

          data.clinicalReasoning
        */
        const clinicalReasoning =
          data.clinicalReasoning || {
            summary: data.summary,
            keyConcerns:
              data.keyConcerns,
            suggestedQuestions:
              data.suggestedQuestions,
          };

        setReasoning({
          summary:
            clinicalReasoning?.summary ||
            "Clinical reasoning support was generated.",

          keyConcerns: Array.isArray(
            clinicalReasoning?.keyConcerns
          )
            ? clinicalReasoning.keyConcerns
            : [],

          suggestedQuestions:
            Array.isArray(
              clinicalReasoning?.suggestedQuestions
            )
              ? clinicalReasoning.suggestedQuestions
              : [],

          aiAvailable:
            data.aiAvailable !== false,

          provider:
            data.provider || "unknown",
        });

        if (data.triageResult) {
          setBackendTriageResult(
            data.triageResult
          );
        }
      } catch (requestError) {
        console.error(
          "Failed to fetch clinical reasoning:",
          requestError
        );

        setError(requestError.message);

        setReasoning({
          summary:
            "Clinical reasoning support is temporarily unavailable.",

          keyConcerns:
            frontendTriageResult?.reasons ||
            [
              "Review the recorded vital signs and reported symptoms directly.",
            ],

          suggestedQuestions: [
            "Confirm symptom onset and progression.",
            "Re-evaluate the patient's current vital signs.",
          ],

          aiAvailable: false,
          provider: "frontend-fallback",
        });
      } finally {
        setLoading(false);
      }
    }

    fetchClinicalReasoning();
  }, [
    assessmentData,
    frontendTriageResult,
    patient,
    symptoms,
    vitals,
  ]);

  function getPriorityBadgeClass(
    priority
  ) {
    switch (
      priority?.toLowerCase()
    ) {
      case "critical":
        return "bg-red-600 text-white";

      case "urgent":
        return "bg-amber-500 text-white";

      case "moderate":
        return "bg-yellow-500 text-white";

      case "low":
      case "routine":
        return "bg-green-600 text-white";

      default:
        return "bg-slate-600 text-white";
    }
  }

  function handleDashboardNavigation() {
    if (
      typeof onNavigateToDashboard ===
      "function"
    ) {
      onNavigateToDashboard();
      return;
    }

    navigate("/dashboard");
  }

  if (
    !loading &&
    Object.keys(patient).length === 0
  ) {
    return (
      <div className="max-w-4xl mx-auto p-6">
        <div className="rounded-lg border border-red-200 bg-red-50 p-6">
          <h1 className="text-xl font-bold text-red-800">
            Assessment data unavailable
          </h1>

          <p className="mt-2 text-red-700">
            The triage result page did not
            receive the patient's assessment.
            Return to the assessment flow and
            submit it again.
          </p>

          <button
            type="button"
            onClick={() =>
              navigate("/dashboard")
            }
            className="mt-4 rounded-md bg-red-600 px-5 py-2 font-medium text-white hover:bg-red-700"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold">
            Triage Assessment Result
          </h1>

          <p className="text-gray-600">
            Patient:{" "}
            {patient.patientName ||
              "N/A"}{" "}
            (
            {patient.age || "N/A"} yrs,{" "}
            {patient.gender || "N/A"})
          </p>
        </div>

        <span
          className={`px-4 py-2 rounded-lg font-bold text-lg ${getPriorityBadgeClass(
            finalTriageResult.priority
          )}`}
        >
          {finalTriageResult.priority ||
            "Routine"}
        </span>
      </div>

      <div className="bg-slate-50 border border-slate-200 p-4 rounded-lg">
        <h2 className="text-lg font-semibold text-slate-800 mb-2">
          Deterministic Safety Triggers
        </h2>

        <ul className="list-disc pl-5 space-y-1 text-slate-700">
          {Array.isArray(
            finalTriageResult.reasons
          ) &&
          finalTriageResult.reasons
            .length > 0 ? (
            finalTriageResult.reasons.map(
              (reason, index) => (
                <li
                  key={`${reason}-${index}`}
                  className="font-medium"
                >
                  {reason}
                </li>
              )
            )
          ) : (
            <li>
              No configured red-flag rule
              was triggered.
            </li>
          )}
        </ul>
      </div>

      <div className="border rounded-lg p-5 bg-white shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b pb-2">
          <h2 className="text-xl font-bold text-gray-900">
            Clinical Reasoning Support
          </h2>

          {!loading && reasoning && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                reasoning.aiAvailable
                  ? "bg-green-100 text-green-700"
                  : "bg-amber-100 text-amber-700"
              }`}
            >
              {reasoning.aiAvailable
                ? "Local AI Ready"
                : "Fallback Mode"}
            </span>
          )}
        </div>

        {loading ? (
          <div className="py-8 text-center text-gray-500 animate-pulse">
            <p className="font-medium">
              Generating clinical reasoning
              support...
            </p>

            <p className="text-sm">
              Reviewing symptoms and vital
              signs.
            </p>
          </div>
        ) : (
          <>
            {error && (
              <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                {error}
              </div>
            )}

            <p className="text-gray-700 italic bg-blue-50 p-3 rounded border border-blue-100">
              {reasoning?.summary ||
                "No clinical summary was returned."}
            </p>

            <div>
              <h3 className="font-semibold text-gray-800 mb-2">
                Key Clinical Concerns:
              </h3>

              <ul className="list-disc pl-5 space-y-1 text-gray-700">
                {reasoning?.keyConcerns
                  ?.length > 0 ? (
                  reasoning.keyConcerns.map(
                    (item, index) => (
                      <li
                        key={`${item}-${index}`}
                      >
                        {item}
                      </li>
                    )
                  )
                ) : (
                  <li>
                    No additional AI concerns
                    were returned.
                  </li>
                )}
              </ul>
            </div>

            <div>
              <h3 className="font-semibold text-gray-800 mb-2">
                Suggested Questions for Nurse
                Review:
              </h3>

              <ul className="list-disc pl-5 space-y-1 text-gray-700">
                {reasoning
                  ?.suggestedQuestions
                  ?.length > 0 ? (
                  reasoning.suggestedQuestions.map(
                    (item, index) => (
                      <li
                        key={`${item}-${index}`}
                      >
                        {item}
                      </li>
                    )
                  )
                ) : (
                  <li>
                    Confirm symptom onset and
                    repeat concerning vital
                    signs.
                  </li>
                )}
              </ul>
            </div>
          </>
        )}
      </div>

      <div className="flex justify-end pt-4">
        <button
          type="button"
          onClick={
            handleDashboardNavigation
          }
          className="px-6 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition"
        >
          Proceed to Clinical Dashboard
        </button>
      </div>
    </div>
  );
}

