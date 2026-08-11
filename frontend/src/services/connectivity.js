export function currentConnectivity(navigatorApi = globalThis.navigator) {
  return navigatorApi?.onLine === false ? "offline" : "online";
}

export function subscribeConnectivity(listener, windowApi = globalThis.window) {
  if (!windowApi?.addEventListener) return () => {};
  const online = () => listener("online");
  const offline = () => listener("offline");
  windowApi.addEventListener("online", online); windowApi.addEventListener("offline", offline);
  return () => { windowApi.removeEventListener("online", online); windowApi.removeEventListener("offline", offline); };
}
