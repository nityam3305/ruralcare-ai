const configuredBaseUrl =
  import.meta.env?.VITE_API_BASE_URL;

export const API_BASE_URL = (
  configuredBaseUrl ||
  "http://localhost:5000"
).replace(/\/+$/, "");

export function apiUrl(path) {
  const normalizedPath = String(
    path || ""
  ).startsWith("/")
    ? path
    : `/${path}`;

  return `${API_BASE_URL}${normalizedPath}`;
}
