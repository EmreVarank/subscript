import React from "react";
import { createRoot } from "react-dom/client";
import { Agentation } from "agentation";

// Agentation React gerektirir; mevcut Vanilla JS arayüzüne yalnızca araç çubuğunu
// ayrı bir kökten ekliyoruz. Yerelde otomatik, başka ortamlarda ?agentation=1 ile açılır.
const query = new URLSearchParams(window.location.search);
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
const enabled = query.get("agentation") === "1" || (isLocal && query.get("agentation") !== "0");

if (enabled) {
  const host = document.createElement("div");
  host.id = "agentation-root";
  document.body.append(host);

  createRoot(host).render(
    React.createElement(Agentation, {
      appName: "subscript",
      identifyingAttributes: ["data-testid", "data-qa", "id"],
      copyFormat: "markdown"
    })
  );
}
