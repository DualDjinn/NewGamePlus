import "./lib/migrateStorageKeys";
import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./i18n";
import App from "./App";
import "./index.css";
import { initProportionalScale } from "./lib/viewportScale";

initProportionalScale();

const IngameMenu = lazy(() => import("./components/IngameMenu"));
const SocialWebSandbox = lazy(() => import("./components/social/SocialWebSandbox"));

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const isIngame = isTauri && getCurrentWindow().label === "ingame";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {!isTauri ? (
      <Suspense fallback={null}>
        <SocialWebSandbox />
      </Suspense>
    ) : isIngame ? (
      <Suspense fallback={null}>
        <IngameMenu />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
