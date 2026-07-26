import { useEffect, useState } from "react";
import {
  Wifi,
  CloudCheck,
  Bot,
  CalendarDays,
  Building2,
} from "lucide-react";

function ClinicStatus() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingSync] = useState(3);
const [lastSync] = useState("Just now");

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="mb-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        {/* Clinic Info */}
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600" />
            <h2 className="text-xl font-bold text-slate-900">
              Community Health Centre
            </h2>
          </div>

          <p className="mt-2 text-sm text-slate-500">
            RuralCare AI is assisting today's patient assessments.
          </p>

          <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <CalendarDays className="h-4 w-4" />
            {today}
          </div>
        </div>

        {/* Status Cards */}
        <div className="grid gap-3 sm:grid-cols-3">
          {/* Online Status */}
          <div
            className={`rounded-2xl px-4 py-3 ${
              isOnline ? "bg-green-50" : "bg-red-50"
            }`}
          >
            <div className="flex items-center gap-2">
              <Wifi
                className={`h-4 w-4 ${
                  isOnline ? "text-green-600" : "text-red-600"
                }`}
              />

              <span
                className={`text-sm font-semibold ${
                  isOnline ? "text-green-700" : "text-red-700"
                }`}
              >
                {isOnline ? "Online" : "Offline"}
              </span>
            </div>
          </div>

          {/* Sync Status */}
          <div
  className={`rounded-2xl px-4 py-3 ${
    isOnline ? "bg-blue-50" : "bg-yellow-50"
  }`}
>
  <div className="flex items-center gap-2">
    <CloudCheck
      className={`h-4 w-4 ${
        isOnline ? "text-blue-600" : "text-yellow-600"
      }`}
    />

    <div>
      <p
        className={`text-sm font-semibold ${
          isOnline ? "text-blue-700" : "text-yellow-700"
        }`}
      >
        {isOnline ? "Synced" : "Pending Sync"}
      </p>

      <p className="text-xs text-slate-500">
        {isOnline
          ? lastSync
          : `${pendingSync} Assessments`}
      </p>
    </div>
  </div>
</div>
            
              

              
    
              
            
          

          {/* AI Status */}
          <div className="rounded-2xl bg-violet-50 px-4 py-3">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-violet-600" />

              <span className="text-sm font-semibold text-violet-700">
                AI Ready
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ClinicStatus;