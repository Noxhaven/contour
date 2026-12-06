import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ContourApp } from "@/components/contour-app";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ContourApp />
  </StrictMode>,
);
