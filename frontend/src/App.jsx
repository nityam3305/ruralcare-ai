import {
  Navigate,
  Route,
  Routes,
} from "react-router-dom";

import ProtectedRoute from "./components/ProtectedRoute";
import ThemeToggle from "./components/ThemeToggle";

import Welcome from "./pages/Welcome";
import LanguageSelection from "./pages/LanguageSelection";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import NewPatientAssessment from "./pages/NewPatientAssessment";
import ClinicalAssessment from "./pages/ClinicalAssessment";
import NurseVerification from "./pages/NurseVerification";
import TriageResult from "./pages/TriageResult";
import SymptomChat from "./pages/SymptomChat";
import DoctorReview from "./pages/DoctorReview";
import CompletedAssessments from "./pages/CompletedAssessments";
import StaffManagement from "./pages/StaffManagement";
import AdminAuditLog from "./pages/AdminAuditLog";
import CareTasks from "./pages/CareTasks";

function App() {
  return (
    <>
      <ThemeToggle />
      <Routes>
      <Route
        path="/"
        element={<Welcome />}
      />

      <Route
        path="/language"
        element={
          <LanguageSelection />
        }
      />

      <Route
        path="/login"
        element={<Login />}
      />

      <Route
        element={<ProtectedRoute />}
      >
        <Route
          path="/dashboard"
          element={<Dashboard />}
        />

      </Route>

      <Route element={<ProtectedRoute allowedRoles={["nurse"]} />}>
        <Route
          path="/assessment"
          element={
            <NewPatientAssessment />
          }
        />

        <Route
          path="/clinical-assessment"
          element={
            <ClinicalAssessment />
          }
        />

        <Route
          path="/verification"
          element={
            <NurseVerification />
          }
        />

        <Route
          path="/triage-result"
          element={<TriageResult />}
        />
        <Route
          path="/symptom-chat" 
          element={<SymptomChat />} />
        <Route
          path="/nurse-verification"
          element={<NurseVerification />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={["doctor"]} />}>
        <Route path="/doctor-review" element={<DoctorReview />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={["doctor", "hospital-admin"]} />}>
        <Route path="/completed-assessments" element={<CompletedAssessments />} />
      </Route>
      <Route element={<ProtectedRoute allowedRoles={["nurse", "doctor", "hospital-admin"]} />}><Route path="/care-tasks" element={<CareTasks />} /></Route>

      <Route element={<ProtectedRoute allowedRoles={["hospital-admin"]} />}>
        <Route path="/staff-management" element={<StaffManagement />} />
        <Route path="/admin-audit" element={<AdminAuditLog />} />
      </Route>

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
    </>
  );
}

export default App;
