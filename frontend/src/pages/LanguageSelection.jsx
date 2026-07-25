import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

const languages = [
  "English",
  "Hindi",
  "Gujarati",
  "Marathi",
  "Bengali",
  "Tamil",
  "Telugu",
  "Kannada",
];

function LanguageSelection() {
  const navigate = useNavigate();

  const [selectedLanguage, setSelectedLanguage] = useState("");

  const handleContinue = () => {
    if (!selectedLanguage) {
      return;
    }

    navigate("/login", {
      state: {
        language: selectedLanguage,
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 px-6 py-10">
      <div className="mx-auto max-w-4xl">
        {/* Main Card */}
        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          {/* Header */}
          <div className="mb-8">
            <p className="text-sm font-semibold text-blue-600">
              Patient Assessment
            </p>

            <h1 className="mt-2 text-3xl font-bold text-slate-900">
              Select Patient Language
            </h1>

            <p className="mt-2 max-w-2xl text-slate-600">
              Choose the language the patient is most comfortable speaking.
              This language will be used during the AI-assisted symptom
              conversation.
            </p>
          </div>

          {/* Language Selection */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {languages.map((language) => {
              const isSelected = selectedLanguage === language;

              return (
                <button
                  key={language}
                  onClick={() => setSelectedLanguage(language)}
                  className={`flex items-center justify-between rounded-2xl border px-5 py-4 text-left font-medium transition ${
                    isSelected
                      ? "border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-100"
                      : "border-slate-200 bg-slate-50 text-slate-800 hover:border-blue-300 hover:bg-blue-50"
                  }`}
                >
                  <span>{language}</span>

                  {isSelected && (
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600">
                      <Check className="h-4 w-4 text-white" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Language */}
          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Selected Patient Language
            </p>

            <p className="mt-1 font-semibold text-slate-900">
              {selectedLanguage || "No language selected"}
            </p>
          </div>

          {/* Navigation */}
          <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button
              onClick={() => navigate("/")}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-5 w-5" />
              Back
            </button>

            <button
              onClick={handleContinue}
              disabled={!selectedLanguage}
              className={`flex items-center justify-center gap-2 rounded-xl px-6 py-3.5 font-semibold text-white transition ${
                selectedLanguage
                  ? "bg-blue-600 hover:bg-blue-700"
                  : "cursor-not-allowed bg-slate-300"
              }`}
            >
              Continue to Login
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default LanguageSelection;