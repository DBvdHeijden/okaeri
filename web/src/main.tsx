import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* One spring for everything that moves, off when the system asks for less motion. */}
    <MotionConfig reducedMotion="user" transition={{ type: "spring", visualDuration: 0.32, bounce: 0 }}>
      <App />
    </MotionConfig>
  </StrictMode>,
);
