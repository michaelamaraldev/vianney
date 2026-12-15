import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
      <Toaster
        position="bottom-right"
        richColors
        closeButton
        toastOptions={{ style: { fontSize: "14px" } }}
      />
    </MotionConfig>
  </StrictMode>,
);
