#!/usr/bin/env node
// Erzeugt styles.css aus den vendorten CSS-Konstanten: die der Kit-Bausteine, die die App zeichnet, und ihre eigenen Regeln (DIACHRONIC_CSS). Das Kit injiziert kein CSS.
// Aufruf: `npm run styles` (nach jedem Neu-Vendoring); `tests/wiring.test.ts` vergleicht styles.css damit. Die Konstanten sind reine Literale (Kit-Wächter), deshalb genügt der Text zwischen den Backticks.
// Die Reihenfolge ist die der Kaskade vor dem Umzug (diachronic@0.4.0).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCES = [
  ["src/vendor/kit-obsidian/critic-editor.ts", "CRITIC_EDITOR_CSS"],
  ["src/vendor/kit-obsidian/critic-review-panel.ts", "CRITIC_REVIEW_CSS"],
  ["src/vendor/kit-obsidian/hub.ts", "HUB_CSS"],
  ["src/vendor/kit-obsidian/redline.ts", "REDLINE_CSS"],
  ["src/vendor/kit-obsidian/review-list.ts", "REVIEW_LIST_CSS"],
  ["src/vendor/kit-obsidian/snapshot-browser.ts", "SNAPSHOT_BROWSER_CSS"],
  ["src/vendor/kit-obsidian/version-list.ts", "VERSION_LIST_CSS"],
  ["src/vendor/kit-obsidian/action-notice.ts", "ACTION_NOTICE_CSS"],
  ["src/vendor/kit-obsidian/collapsible.ts", "COLLAPSIBLE_CSS"],
  ["src/vendor/kit-obsidian/endpoint-list.ts", "ENDPOINT_LIST_CSS"],
  ["src/vendor/kit-obsidian/request-section.ts", "REQUEST_SECTION_CSS"],
  ["src/vendor/kit-obsidian/confirm.ts", "MODAL_TITLE_CSS"],
  ["src/vendor/kit-app/diachronic/styles.ts", "DIACHRONIC_CSS"],
  ["src/vendor/kit-obsidian/prompt-text.ts", "PROMPT_TEXT_CSS"],
  ["src/vendor/kit-obsidian/segmented-control.ts", "SEGMENTED_CONTROL_CSS"],
  ["src/vendor/kit-obsidian/setting-body-host.ts", "SETTING_BODY_HOST_CSS"],
  ["src/vendor/kit-obsidian/settings-overview.ts", "SETTINGS_OVERVIEW_CSS"],
  ["src/vendor/kit-obsidian/status-indicator.ts", "STATUS_INDICATOR_CSS"],
];

export function buildStyles() {
  const blocks = SOURCES.map(([file, name]) => {
    const m = new RegExp(`export const ${name}(?::\\s*string)? = \`([^\`]*)\``).exec(readFileSync(join(ROOT, file), "utf8"));
    if (!m) throw new Error(`${name} fehlt in ${file}`);
    return `/* ── ${name} (${file}) ── */\n${m[1].trim()}`;
  });
  return `/* Erzeugt von scripts/build-styles.mjs aus den vendorten CSS-Konstanten — nicht hier ändern, die Quelle liegt in obsidian-kit. Nur Theme-Variablen (UI-STANDARD §3). */\n\n${blocks.join("\n\n")}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(join(ROOT, "styles.css"), buildStyles());
