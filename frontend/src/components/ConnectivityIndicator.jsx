import { useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { currentConnectivity, subscribeConnectivity } from "../services/connectivity.js";

export default function ConnectivityIndicator({ retryPending = false }) {
  const [connectivity, setConnectivity] = useState(() => currentConnectivity());
  useEffect(() => subscribeConnectivity(setConnectivity), []);
  const offline = connectivity === "offline";
  const label = retryPending ? "Reconnecting / retry pending" : offline ? "Offline — assessment saved locally" : "Online";
  const Icon = retryPending ? RefreshCw : offline ? CloudOff : Cloud;
  return <div role="status" className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${offline || retryPending ? "border-amber-300 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-800"}`}>
    <Icon className={`h-4 w-4 ${retryPending ? "animate-spin" : ""}`} /> {label}
  </div>;
}
