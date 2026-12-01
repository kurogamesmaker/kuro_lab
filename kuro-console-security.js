/*
 * KURO Console Security — shared bootstrap
 *
 * Loaded by the KURO Lab Worker on every HTML page served by this site.
 * This file intentionally contains only the shared entry point for now.
 * Console notices and paste-safety guidance will be added in a later update.
 */
(() => {
  "use strict";

  if (typeof window === "undefined") return;

  const key = "__KURO_CONSOLE_SECURITY__";
  const current = window[key];

  if (current && current.loaded) return;

  window[key] = {
    ...(current && typeof current === "object" ? current : {}),
    version: "20261201-base1",
    loaded: true
  };
})();
