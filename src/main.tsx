import { BrowserRouter } from "react-router-dom";
import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/source-code-pro/400.css";
import "../color.css";
import "./app.css";
import "./studio.css";
import App from "./App";
import { StudioBrandProvider } from "./lib/studio-brand";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StudioBrandProvider><BrowserRouter><App /></BrowserRouter></StudioBrandProvider>
  </React.StrictMode>,
);
