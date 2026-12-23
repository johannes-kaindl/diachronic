import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lies = (datei: string): string => readFileSync(datei, "utf8");
const manifest = JSON.parse(lies("manifest.json")) as { minAppVersion: string };

// Die Untergrenze ist der Floor des Dachs (Welle 40, 2026-12-02; Welle 50, 2026-12-23: 1.16.2): die aktuelle öffentliche Version, und der GUI-Smoke fährt dagegen.
// Wer sie senkt, braucht eine Messung auf der niedrigeren Version und ändert diese Konstante mit.
const GEMESSENE_UNTERGRENZE = "1.16.2";

describe("minAppVersion", () => {
  it("steht auf der gemessenen Untergrenze", () => {
    expect(manifest.minAppVersion).toBe(GEMESSENE_UNTERGRENZE);
  });

  it.each(["README.md", "README.de.md"])("%s nennt dieselbe Version im Abzeichen und in den Voraussetzungen", (datei) => {
    const text = lies(datei);
    expect(text).toContain(`**Obsidian ${manifest.minAppVersion}+**`);
    expect(text).toContain(`platform-Obsidian%20${manifest.minAppVersion}%2B`);
  });
});
