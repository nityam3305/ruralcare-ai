import {
  AlertCircle,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function Login() {
  const navigate = useNavigate();
  const location = useLocation();

  const {
    login,
    isAuthenticated,
  } = useAuth();

  const [form, setForm] = useState({
    username: "",
    password: "",
  });

  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // If already logged in, don't show login page
  useEffect(() => {
    if (isAuthenticated) {
      navigate("/dashboard", {
        replace: true,
      });
    }
  }, [isAuthenticated, navigate]);

  const handleChange = (field, value) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));

    // Clear error when user starts typing
    if (error) {
      setError("");
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    setError("");

    const username = form.username.trim();
    const password = form.password;

    if (!username) {
      setError("Please enter your username.");
      return;
    }

    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setIsSubmitting(true);

    // Small delay to simulate authentication
    setTimeout(() => {
      const result = login(username, password);

      if (!result.success) {
        setError(result.message);
        setIsSubmitting(false);
        return;
      }

      // If user originally came from a protected page,
      // return them there. Otherwise go to dashboard.
      const destination =
        location.state?.from || "/dashboard";

      navigate(destination, {
        replace: true,
      });

      setIsSubmitting(false);
    }, 500);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-10">
      <div className="w-full max-w-md">
        {/* Logo / Brand */}
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 shadow-sm">
            <ShieldCheck className="h-7 w-7 text-white" />
          </div>

          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            RuralCare AI
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Rural Triage Assistant
          </p>
        </div>

        {/* Login Card */}
        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-slate-900">
              Healthcare Worker Login
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              Sign in to access the clinic dashboard and
              patient triage queue.
            </p>
          </div>

          {/* Error */}
          {error && (
            <div className="mb-5 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
              <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />

              <p className="text-sm font-medium text-red-700">
                {error}
              </p>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="space-y-5"
          >
            {/* Username */}
            <div>
              <label
                htmlFor="username"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Username
              </label>

              <div className="relative">
                <UserRound className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />

                <input
                  id="username"
                  type="text"
                  value={form.username}
                  onChange={(event) =>
                    handleChange(
                      "username",
                      event.target.value
                    )
                  }
                  placeholder="Enter username"
                  autoComplete="username"
                  disabled={isSubmitting}
                  className="w-full rounded-xl border border-slate-300 px-12 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="password"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Password
              </label>

              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />

                <input
                  id="password"
                  type="password"
                  value={form.password}
                  onChange={(event) =>
                    handleChange(
                      "password",
                      event.target.value
                    )
                  }
                  placeholder="Enter password"
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  className="w-full rounded-xl border border-slate-300 px-12 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
                />
              </div>
            </div>

            {/* Login Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Signing In...
                </>
              ) : (
                "Log In"
              )}
            </button>
          </form>

          {/* Demo Credentials */}
          <div className="mt-6 rounded-2xl border border-blue-100 bg-blue-50 p-5">
            <p className="text-sm font-bold text-blue-900">
              Demo Login
            </p>

            <div className="mt-3 space-y-1 text-sm text-blue-900/80">
              <p>
                <span className="font-semibold">
                  Username:
                </span>{" "}
                nurse
              </p>

              <p>
                <span className="font-semibold">
                  Password:
                </span>{" "}
                ruralcare123
              </p>
            </div>
          </div>

          {/* Security Notice */}
          <div className="mt-6 flex gap-3 border-t border-slate-100 pt-6">
            <ShieldCheck className="h-5 w-5 shrink-0 text-blue-600" />

            <p className="text-xs leading-5 text-slate-500">
              This is a demonstration authentication system
              for the RuralCare AI hackathon prototype.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Login;