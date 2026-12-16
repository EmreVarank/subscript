// Run before the first visible element, including on standalone pages.
(() => {
  const { body } = document;
  function apply(palette, mode) {
    body.dataset.palette = palette === "navy" ? "navy" : "forest";
    const dark = mode === "dark";
    body.classList.toggle("dark-theme", dark);
    const toggle = document.getElementById("themeToggle");
    if (toggle) toggle.checked = dark;
    for (const input of document.querySelectorAll(".appearance-options input")) {
      input.checked = input.value === (input.name === "palette" ? body.dataset.palette : mode);
    }
  }

  function restore() {
    try {
      apply(localStorage.getItem("subscript_palette"), localStorage.getItem("subscript_theme") || "light");
    } catch {
      apply("forest", "light");
    }
  }

  restore();
  document.addEventListener("DOMContentLoaded", restore);
  window.addEventListener("pageshow", restore);
  window.addEventListener("storage", ({ key }) => {
    if (!key || key === "subscript_palette" || key === "subscript_theme") restore();
  });
  document.addEventListener("change", ({ target }) => {
    if (!target.matches("#themeToggle, .appearance-options input")) return;
    const palette = target.name === "palette" ? target.value : body.dataset.palette;
    let mode = body.classList.contains("dark-theme") ? "dark" : "light";
    if (target.name === "displayMode") mode = target.value;
    if (target.id === "themeToggle") mode = target.checked ? "dark" : "light";
    apply(palette, mode);
    const status = document.getElementById("appearanceStatus");
    try {
      localStorage.setItem("subscript_palette", palette);
      localStorage.setItem("subscript_theme", mode);
      if (status) status.textContent = "Seçimlerin bu tarayıcıda kaydedildi.";
    } catch {
      if (status) status.textContent = "Seçimlerin uygulandı ancak kaydedilemedi.";
    }
  });
})();
