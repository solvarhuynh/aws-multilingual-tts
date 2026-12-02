import React from "react";
import ReactDOM from "react-dom/client";
import BrowserLayout from "./components/BrowserLayout";
import { EMBEDDED_APP } from "../../shared/browser-layout";
import "./styles.css";

if (window.parent === window || location.pathname !== EMBEDDED_APP) {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <BrowserLayout />
    </React.StrictMode>,
  );
}
