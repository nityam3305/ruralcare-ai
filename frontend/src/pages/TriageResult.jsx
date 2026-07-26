import React, { useEffect, useState, useRef } from 'react';

export default function TriageResult({ assessmentData, onNavigateToDashboard }) {
  const [reasoning, setReasoning] = useState(null);
  const [loading, setLoading] = useState(true);
  const hasFetchedRef = useRef(false);

  const { patient, vitals, symptoms, triageResult } = assessmentData || {};

  useEffect(() => {
    // Prevent duplicate triggers caused by React Strict Mode or re-renders
    if (hasFetchedRef.current) return;
    hasFetchedRef.current = true;

    async function fetchClinicalReasoning() {
      setLoading(true);
      try {
        const response = await fetch('http://localhost:5000/api/clinical-reasoning', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patient, vitals, symptoms, triageResult }),
        });

        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        
        const data = await response.json();
        setReasoning(data);
      } catch (err) {
        console.error("Failed to fetch clinical reasoning:", err);
        // Fallback UI data on network/server error
        setReasoning({
          summary: "Clinical reasoning support is temporarily unavailable.",
          keyConcerns: triageResult?.reasons || ["Review vitals and reported symptoms directly."],
          suggestedQuestions: [
            "Confirm symptom onset and progression.",
            "Re-evaluate current vital signs."
          ]
        });
      } finally {
        setLoading(false);
      }
    }

    fetchClinicalReasoning();
  }, [patient, vitals, symptoms, triageResult]);

  const getPriorityBadgeClass = (priority) => {
    switch (priority?.toLowerCase()) {
      case 'critical': return 'bg-red-600 text-white';
      case 'urgent': return 'bg-amber-500 text-white';
      default: return 'bg-green-600 text-white';
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      {/* Priority Banner Header */}
      <div className="flex items-center justify-between border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold">Triage Assessment Result</h1>
          <p className="text-gray-600">Patient: {patient?.patientName || 'N/A'} ({patient?.age} yrs, {patient?.gender})</p>
        </div>
        <span className={`px-4 py-2 rounded-lg font-bold text-lg ${getPriorityBadgeClass(triageResult?.priority)}`}>
          {triageResult?.priority || 'Routine'}
        </span>
      </div>

      {/* Deterministic Safety Reasons (Always Rendered First) */}
      <div className="bg-slate-50 border border-slate-200 p-4 rounded-lg">
        <h2 className="text-lg font-semibold text-slate-800 mb-2">Deterministic Safety Triggers</h2>
        <ul className="list-disc pl-5 space-y-1 text-slate-700">
          {triageResult?.reasons?.map((reason, idx) => (
            <li key={idx} className="font-medium">{reason}</li>
          )) || <li>No red flag rules triggered. Baseline assessment applied.</li>}
        </ul>
      </div>

      {/* AI Clinical Reasoning Section */}
      <div className="border rounded-lg p-5 bg-white shadow-sm space-y-4">
        <h2 className="text-xl font-bold text-gray-900 border-b pb-2">Clinical Reasoning Support</h2>
        
        {loading ? (
          <div className="py-8 text-center text-gray-500 animate-pulse">
            <p className="font-medium">Generating clinical reasoning support...</p>
            <p className="text-sm">Evaluating symptoms and vital trends against clinical context.</p>
          </div>
        ) : (
          <>
            <p className="text-gray-700 italic bg-blue-50 p-3 rounded border border-blue-100">
              {reasoning?.summary}
            </p>

            <div>
              <h3 className="font-semibold text-gray-800 mb-2">Key Clinical Concerns:</h3>
              <ul className="list-disc pl-5 space-y-1 text-gray-700">
                {reasoning?.keyConcerns?.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="font-semibold text-gray-800 mb-2">Suggested Questions for Nurse Review:</h3>
              <ul className="list-disc pl-5 space-y-1 text-gray-700">
                {reasoning?.suggestedQuestions?.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>

      <div className="flex justify-end pt-4">
        <button
          onClick={onNavigateToDashboard}
          className="px-6 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition"
        >
          Proceed to Clinical Dashboard
        </button>
      </div>
    </div>
  );
}