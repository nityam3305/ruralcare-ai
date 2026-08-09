import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App";
import AuthProvider from "./context/AuthContext";
import {
  applyRootTheme,
  getSystemPrefersDark,
  resolveTheme,
  safelyReadPreference,
} from "./services/themeState";

import "./index.css";

applyRootTheme(resolveTheme(safelyReadPreference(), getSystemPrefersDark()));

ReactDOM.createRoot(
  document.getElementById("root")
).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
