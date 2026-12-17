// Verdrahtung der Plugin-Hülle: die Klasse ruft die App, die styles.css ist die erzeugte Fassung der vendorten CSS-Konstanten, und die getrackte Fixture liest die App ohne Befund. Die Fachtests laufen in obsidian-kit (`tests/apps/diachronic/`).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";
import DiachronicPlugin from "../src/main";
import * as app from "../src/vendor/kit-app/diachronic";
import { readStandFile } from "../src/vendor/kit/stand-file";
import { STAND_FORMAT } from "../src/vendor/kit-app/diachronic/core/types";
import { buildStyles } from "../scripts/build-styles.mjs";

vi.mock("../src/vendor/kit-app/diachronic", async (original) => ({ ...(await original<typeof app>()), mountDiachronic: vi.fn() }));

describe("Plugin-Hülle", () => {
  it("onload ruft mountDiachronic mit dem Plugin", async () => {
    const plugin = Object.create(DiachronicPlugin.prototype) as DiachronicPlugin;
    await plugin.onload();
    expect(app.mountDiachronic).toHaveBeenCalledWith(plugin);
  });
});

describe("styles.css", () => {
  const css = readFileSync("styles.css", "utf8");
  it("ist die erzeugte Fassung (nach jedem Neu-Vendoring: npm run styles)", () => {
    expect(css).toBe(buildStyles());
  });
  it("trägt jede *_CSS-Konstante der vendorten Bausteine wortgleich, ohne Einsetzungs-Rest", () => {
    const dir = "src/vendor/kit-obsidian";
    expect(findVendoredCss(dir).length).toBeGreaterThan(0);
    expect(missingKitCss(dir, css)).toEqual([]);
    expect(css).not.toContain("${");
  });
});

describe("getrackte Fixture", () => {
  it("enthält Stand-Dateien, die der Leser der App ohne Befund annimmt", () => {
    const dir = "fixtures/vault/notes/Diachronic/beispiel";
    const names = readdirSync(dir);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) {
      expect(n.endsWith(".md")).toBe(true);
      expect(readStandFile(readFileSync(join(dir, n), "utf8"), STAND_FORMAT)).toMatchObject({ problems: [], stand: { meta: { docId: "beispiel" } } });
    }
  });
});
