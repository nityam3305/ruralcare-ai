import { Navigate, Route, Routes } from "react-router-dom";

import ProtectedRoute from "./components/ProtectedRoute";
import Welcome from "./pages/Welcome";
import LanguageSelection from "./pages/LanguageSelection";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import NewPatientAssessment from "./pages/NewPatientAssessment";
import SymptomChat from "./pages/SymptomChat";
import NurseVerification from "./pages/NurseVerification";
import Vitals from "./pages/Vitals";
import TriageResult from "./pages/TriageResult";

function App() {
  return (
    <Routes>
      {/* =========================
          PUBLIC ROUTES
      ========================== */}

      <Route
        path="/"
        element={<Welcome />}
      />

      <Route
        path="/language"
        element={<LanguageSelection />}
      />

      <Route
        path="/login"
        element={<Login />}
      />

      {/* =========================
          PROTECTED ROUTES
      ========================== */}

      <Route element={<ProtectedRoute />}>
        <Route
          path="/dashboard"
          element={<Dashboard />}
        />

        <Route
          path="/assessment"
          element={<NewPatientAssessment />}
        />

        <Route
          path="/vitals"
          element={<Vitals />}
        />

        <Route
          path="/symptom-chat"
          element={<SymptomChat />}
        />

        <Route
          path="/verification"
          element={<NurseVerification />}
        />

        <Route
          path="/triage-result"
          element={<TriageResult />}
        />
      </Route>

      {/* =========================
          FALLBACK
      ========================== */}

      <Route
        path="*"
        element={
          <Navigate
            to="/"
            replace
          />
        }
      />
    </Routes>
  );
}

export default App;