/**
 * Aufnahmen für die Store-Bilder und den README-Clip: dunkel, ohne linke Seitenleiste, am Desktop und in der Mobil-Emulation. Die README-Bilder bleiben
 * bei `shots.ts`. Vertrag: `docs/images/README.md` § Store listing. Gemeinsame Schritte (dunkel, Fenstermaß, Herkunft, Bild samt JSON, Sequenz):
 * `tools/obsidian-cdp/` im Dach.
 *
 * ```bash
 * npm run build && npm run shots -- --setup
 * # Zweitinstanz mit eigenem Profil und Port, Lock holen, Arbeitsbaum committet (Dach: tools/obsidian-cdp/messlauf.sh mit RUNNER=listing)
 * npm run listing -- --port <port> [--only entscheiden,seite]
 * ```
 *
 * Die Daten sind erfunden (`docs/images/fixture/listing/`): ein Text vor und nach dem Umschreiben. Kennung, Eingangsstand, Marken und Kommentar
 * entstehen zur Laufzeit aus dem Plugin-Kern, mit festem Datum. In den Clips läuft „Mark changes“ echt im Plugin. Am Ende steht der Wegwerf-Vault
 * wieder wie nach `--setup`, samt den Einstellungen des Plugins und von Obsidian.
 *
 * `entscheiden-karten` (Rückfall, falls die Knöpfe im Text nicht tragen) läuft nur auf ausdrückliche Wahl mit `--only`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, env, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, clearNotices, closeExtraLeaves, installiereAbbruch, mitAufraeumen, openNote, pollUntil, requireVisible, schliesseDialog } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben, tasteSenden } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import { setWindowSize, type Rect } from "../../../tools/obsidian-cdp/shot.js";
import { requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { writeDocMeta } from "../src/vendor/kit-app/diachronic/core/doc-meta.js";
import { markRound, startDocument } from "../src/vendor/kit-app/diachronic/core/marking.js";
import { splitDoc } from "../src/vendor/kit-app/diachronic/core/meta-zone.js";
import { diachronicReview } from "../src/vendor/kit-app/diachronic/core/review.js";
import { standId } from "../src/vendor/kit-app/diachronic/core/stand-plan.js";
import { STAND_FORMAT } from "../src/vendor/kit-app/diachronic/core/types.js";
import { renderStandFile, STAND_EXT } from "../src/vendor/kit/stand-file.js";
import { addStand, type StoredStand } from "../src/vendor/kit/version-chain.js";
import { EDITOR, PLUGIN_ID, REPO_NAME, REPO_ROOT, setzeZurueck, sleep } from "./smoke-lib.js";

const OUT_DIR = "out/listing";
const DATEN = "docs/images/fixture/listing";
const NOTIZ = "Robin's party";
const PFAD = `${NOTIZ}.md`;
const DOC_ID = "listing1";
const AUTOR = "Alex";
/** Tag und Monat gleich: keine zweite Lesart im Bild. */
const ZEIT = "2026-10-10T10:10:00Z";
const ZEIT_MARKIERT = "2026-10-10T10:20:00Z";
const KOMMENTAR = { autor: "Sam", text: "What time?" };
/** iPhone Pro Max, wie bei den Schwester-Plugins. */
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
const DICHTE = 3;
/** Clip mit Knöpfen im Text: breit und flach, sonst fällt 16-px-Schrift im Clip unter 26 px. */
const CLIP_BREIT = { breite: 800, hoehe: 317 };
/** Rückfall mit den Karten: schmal und hoch (höchstens 438 × 409). */
const CLIP_SCHMAL = { breite: 430, hoehe: 408 };

const q = (wert: unknown): string => JSON.stringify(wert);
const PLUGIN = `app.plugins.plugins[${q(PLUGIN_ID)}]`;
const ANSICHT = `app.workspace.getLeavesOfType("diachronic-view")[0]?.view.contentEl`;
const KARTEN = `[...document.querySelectorAll(".diachronic-review .okit-review-card.is-change")]`;
const SEITE = `document.querySelector(".modal.diachronic-page")`;
const PALETTE = `document.querySelector(".prompt")`;
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

/** Der Treiber erkennt den Zustand nicht (anderes DOM, andere Version): der Lauf bricht ab. */
class ZustandUnbekannt extends Error {}

/** Eine Logzeile je Schritt, mit Uhrzeit; der letzte steht in der Fehlermeldung des Motivs. */
let letzterSchritt = "";
function spur(text: string): void {
  letzterSchritt = text;
  console.log(`    · ${new Date().toISOString().slice(11, 23)} ${text}`);
}

async function diagnose(cdp: Cdp): Promise<string> {
  const ordner = env["LISTING_DIAGNOSE"] ?? join(cwd(), OUT_DIR);
  mkdirSync(ordner, { recursive: true });
  const pfad = join(ordner, "zustand-unbekannt.html");
  writeFileSync(pfad, await cdp.evaluate<string>("return document.body.outerHTML;").catch((e: unknown) => String(e)));
  return pfad;
}

async function warte<T>(cdp: Cdp, ausdruck: string, was: string, ms = 15_000): Promise<T> {
  // Elemente und Obsidian-Objekte lassen sich nicht über CDP zurückgeben („Object reference chain is too long“), sie zählen nur als erfüllt.
  const wert = await pollUntil<T>(cdp, `const w = await (async () => (${ausdruck}))(); if (!w) return null; return typeof w !== "object" || Object.getPrototypeOf(w) === Object.prototype ? w : true;`, ms, 150);
  if (wert === null) throw new ZustandUnbekannt(`${was} (HTML: ${await diagnose(cdp)})`);
  return wert;
}

// ---------------------------------------------------------------------------
// Daten: aus dem Plugin-Kern, mit festen Zeiten
// ---------------------------------------------------------------------------

type Lage = "umgeschrieben" | "markiert" | "kommentiert";

const lies = (name: string): string => readFileSync(join(REPO_ROOT, DATEN, name), "utf8");

interface Stand { pfad: string; text: string }

/** Die Notiz in der gewünschten Lage samt ihren Ständen (Eingang, nach dem Markieren auch „marked“), so wie die Befehle des Plugins sie schreiben. */
function daten(lage: Lage): { text: string; staende: Stand[] } {
  const vorher = lies("before.md");
  const nachher = lies("after.md");
  const gehalten = startDocument(vorher, { id: DOC_ID, version: null, participants: [], author: AUTOR });
  if (!gehalten.ok) throw new Error(`Daten: Eingang (${gehalten.reason})`);
  const eingang = splitDoc(gehalten.content);
  if (!eingang.ok) throw new Error("Daten: Eingang unlesbar");
  const r = addStand([], gehalten.content, { id: standId("incoming", 1, "listing"), docId: DOC_ID, time: ZEIT, author: AUTOR, name: "Round 1 – incoming", anchor: true });
  const datei = (w: StoredStand): Stand => ({ pfad: `Diachronic/${DOC_ID}/${w.meta.id}.${STAND_EXT}`, text: renderStandFile(w, STAND_FORMAT) });
  if (r.write.length !== 1) throw new Error("Daten: kein Eingangsstand");
  let text = gehalten.content.replace(eingang.parts.body, () => nachher);
  if (lage === "umgeschrieben") return { text, staende: r.write.map(datei) };
  let n = 0;
  const marken = markRound({ text, baseBody: eingang.parts.body, author: AUTOR, time: ZEIT, round: 1, newId: () => `v${++n}` });
  if (!marken.ok || marken.added.length !== 2) throw new Error("Daten: es entstehen nicht genau zwei Marken");
  text = marken.text;
  const m = addStand(r.chain, text, { id: standId("marked", 1, "listing"), docId: DOC_ID, time: ZEIT_MARKIERT, author: AUTOR, name: "Round 1 – marked" });
  if (lage === "kommentiert") {
    const marke = "{~~Friday~>Saturday~~}";
    const start = text.indexOf(marke);
    const k = diachronicReview.addComment(text, { start, end: start + marke.length }, { author: KOMMENTAR.autor, time: ZEIT, round: 1, body: KOMMENTAR.text, newId: () => "k1" });
    if (!k.ok) throw new Error(`Daten: Kommentar (${k.reason})`);
    text = k.text;
  }
  if (!writeDocMeta(text, { id: DOC_ID, version: null, round: 1, status: "in-review", participants: [AUTOR] }).ok) throw new Error("Daten: Frontmatter");
  return { text, staende: [...r.write, ...m.write].map(datei) };
}

/** Der Text ohne Frontmatter und Metadaten-Block, wie ihn der Editor zeigt, sobald nichts mehr offen ist. */
const ERGEBNIS = (): string => lies("after.md").replace("Bring a chair.\n", "").replace(/\n$/, "");

async function rumpf(cdp: Cdp): Promise<string> {
  const text = await cdp.evaluate<string>(`const ed = ${EDITOR}; return ed ? ed.getValue() : "";`);
  const s = splitDoc(text);
  if (!s.ok) throw new ZustandUnbekannt("der Metadaten-Block der Notiz ist nicht lesbar");
  return s.parts.body.replace(/\n$/, "");
}

// ---------------------------------------------------------------------------
// Vault, Einstellungen, Ansicht
// ---------------------------------------------------------------------------

const OBSIDIAN_WERTE = ["showRibbon", "propertiesInDocument", "readableLineLength", "showInlineTitle", "spellcheck", "theme", "cssTheme"];

async function seitenfensterZu(cdp: Cdp): Promise<void> {
  await schliesseDialog(cdp).catch(() => undefined);
  await cdp.evaluate(`
    for (const m of document.querySelectorAll(".prompt")) m.closest(".modal-container")?.querySelector(".modal-bg")?.click();
    app.workspace.detachLeavesOfType("diachronic-view");
    return true;
  `);
}

/** Vault leer von Listing-Resten, Plugin-Einstellungen für die Aufnahme, Notiz und Eingangsstand schreiben, Notiz öffnen. */
async function frisch(cdp: Cdp, lage: Lage, ansicht: "cards" | "inline"): Promise<void> {
  spur(`Vault herrichten: ${lage}, Prüfansicht ${ansicht}`);
  await seitenfensterZu(cdp);
  await cdp.evaluate(`const f = app.vault.getAbstractFileByPath(${q(PFAD)}); if (f) await app.vault.delete(f, true); return true;`);
  await setzeZurueck(cdp);
  await cdp.evaluate(`
    const p = ${PLUGIN};
    Object.assign(p.settings, { authorName: ${q(AUTOR)}, reviewView: ${q(ansicht)}, exclusionOffered: true, colorByAuthor: false });
    await p.saveSettings();
    return true;
  `);
  const d = daten(lage);
  const ordner = `Diachronic/${DOC_ID}`;
  await cdp.evaluate(`
    const a = app.vault.adapter;
    let pfad = "";
    for (const teil of ${q(ordner)}.split("/")) { pfad = pfad ? pfad + "/" + teil : teil; if (!(await a.exists(pfad))) await a.mkdir(pfad); }
    for (const s of ${q(d.staende)}) await a.write(s.pfad, s.text);
    // Erst leer anlegen: eine neu angekommene Datei mit fremder Kennung meldete das Plugin als Ankunft.
    await app.vault.create(${q(PFAD)}, "");
    await new Promise((r) => setTimeout(r, 600));
    return true;
  `);
  await openNote(cdp, PFAD, d.text, "source");
  await closeExtraLeaves(cdp);
  const zeile = d.text.slice(0, d.text.indexOf("Hi Sam")).split("\n").length - 1;
  await cdp.evaluate(`const ed = ${EDITOR}; ed.setCursor({ line: ${zeile}, ch: 0 }); return true;`);
  await clearNotices(cdp);
  await warte(cdp, `(${EDITOR})?.getValue() === ${q(d.text)} && ${q(d.staende.map((s) => s.pfad))}.every((p) => app.vault.getAbstractFileByPath(p))`, "Notiz oder Stände stehen nicht");
}

const zeigerWeg = (cdp: Cdp): Promise<unknown> => cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });

/** Echter Klick auf die Mitte des Elements, das `finde` liefert. */
async function klickAuf(cdp: Cdp, finde: string, was: string): Promise<{ x: number; y: number }> {
  const p = await warte<{ x: number; y: number }>(cdp, `(() => { const e = ${finde}; if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 1 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, `${was} fehlt`);
  const fremd = await cdp.evaluate<string>(`const z = ${finde}; const o = document.elementFromPoint(${p.x}, ${p.y}); return !z || !o || z === o || z.contains(o) ? "" : o.tagName + "." + o.getAttribute("class");`);
  if (fremd) throw new Error(`${was} ist verdeckt von ${fremd}`);
  spur(`Klick: ${was} bei ${Math.round(p.x)},${Math.round(p.y)}`);
  const m = { x: p.x, y: p.y, button: "left", clickCount: 1 };
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseMoved", button: "none" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mousePressed" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseReleased" });
  return p;
}

/** Jeder Text steht in `wurzel` sichtbar und ganz im Ausschnitt. */
async function sichtbar(cdp: Cdp, box: Rect, texte: string[], wurzel: string): Promise<void> {
  const fehlt = await cdp.evaluate<string[]>(`
    const wurzel = ${wurzel};
    if (!wurzel) return ${q(texte)};
    const knoten = [];
    const lauf = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
    while (lauf.nextNode()) knoten.push(lauf.currentNode);
    return ${q(texte)}.filter((text) => !knoten.some((k) => {
      if (!k.textContent.includes(text) || !k.parentElement.checkVisibility()) return false;
      const bereich = document.createRange();
      bereich.selectNodeContents(k);
      const r = bereich.getBoundingClientRect();
      return r.width > 0 && r.height > 1 && r.left >= ${box.x - 1} && r.right <= ${box.x + box.width + 1} && r.top >= ${box.y - 1} && r.bottom <= ${box.y + box.height + 1};
    }));
  `);
  if (fehlt.length > 0) throw new Error(`nicht sichtbar im Ausschnitt: ${fehlt.join(" | ")}`);
}

/** Jedes Element zu `ausdruck` (liefert eine Liste) liegt ganz im Ausschnitt; `anzahl` Stück müssen es sein. */
async function ganzImBild(cdp: Cdp, box: Rect, ausdruck: string, anzahl: number, was: string): Promise<void> {
  const l = await cdp.evaluate<{ n: number; raus: number }>(`
    const e = [...(${ausdruck})];
    return { n: e.length, raus: e.filter((x) => { const r = x.getBoundingClientRect(); return !(r.height > 1 && r.left >= ${box.x - 1} && r.right <= ${box.x + box.width + 1} && r.top >= ${box.y - 1} && r.bottom <= ${box.y + box.height + 1}); }).length };
  `);
  if (l.n !== anzahl || l.raus > 0) throw new Error(`${was}: ${l.n} statt ${anzahl}, ${l.raus} außerhalb des Ausschnitts`);
}

async function fenster(cdp: Cdp, breite: number, hoehe: number): Promise<Rect> {
  await cdp.evaluate(`window.require("electron").remote.getCurrentWindow().setMinimumSize(200, 200); return true;`);
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await setWindowSize(cdp, breite, hoehe);
  const messen = (): Promise<{ w: number; h: number }> => cdp.evaluate("return { w: window.innerWidth, h: window.innerHeight };");
  let ist = await messen();
  if (ist.h < hoehe - 2) {
    // macOS macht kein Fenster höher als der freie Bildschirm; die Fläche gibt dann die Emulation vor, ohne Mobil-Modus und mit der Dichte des Bildschirms.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: breite, height: hoehe, deviceScaleFactor: 0, mobile: false });
    await sleep(500);
    ist = await messen();
    console.log(`      · Fenster ${breite} × ${hoehe} emuliert, der Bildschirm ist niedriger`);
  }
  if (Math.abs(ist.w - breite) > 2 || Math.abs(ist.h - hoehe) > 2) throw new Error(`Fenster ${ist.w} × ${ist.h} statt ${breite} × ${hoehe}`);
  return { x: 0, y: 0, width: ist.w, height: ist.h };
}

/** Tab „Review“ der Seitenleiste öffnen (am Telefon die rechte Schublade). */
async function seitenleiste(cdp: Cdp): Promise<void> {
  spur("Seitenleiste öffnen");
  await cdp.evaluate(`app.commands.executeCommandById(${q(`${PLUGIN_ID}:open-view`)}); app.workspace.rightSplit.expand(); return true;`);
  await warte(cdp, `document.querySelector('.diachronic-view .okit-hub-tab[data-tab="review"]')`, "die Ansicht öffnet nicht");
  await cdp.evaluate(`document.querySelector('.diachronic-view .okit-hub-tab[data-tab="review"]').click(); return true;`);
  await warte(cdp, `document.querySelector(".diachronic-actions button") && !document.querySelector(".diachronic-actions").hidden`, "die Knopfleiste erscheint nicht");
  await sleep(500);
}

/** Tab „Stands“ öffnen und den Eingangsstand wählen; vorher steht die Seitenleiste mit dem Tab „Review“. */
async function staendeOeffnen(cdp: Cdp): Promise<void> {
  await seitenleiste(cdp);
  spur("Tab „Stands“ öffnen");
  await cdp.evaluate(`document.querySelector('.diachronic-view .okit-hub-tab[data-tab="stands"]').click(); return true;`);
  await warte(cdp, `document.querySelectorAll(".diachronic-stands .okit-vlist-row").length === 2`, "die Liste zeigt nicht zwei Stände");
  spur("Eingangsstand wählen");
  await cdp.evaluate(`[...document.querySelectorAll(".diachronic-stands .okit-vlist-row")].find((z) => z.textContent.includes("incoming")).click(); return true;`);
  await warte(cdp, `document.querySelector(".diachronic-stands-selected")?.textContent.includes("Round 1 – incoming") && document.querySelectorAll(".diachronic-stands-bar button").length === 3`, "der Eingangsstand ist nicht gewählt");
  await sleep(400);
}

/** Breite der rechten Seitenleiste, wie mit dem Ziehen am Rand. */
async function leistenBreite(cdp: Cdp, breite: number): Promise<void> {
  await cdp.evaluate(`
    const s = app.workspace.rightSplit;
    if (typeof s.setSize === "function") s.setSize(${breite}); else s.containerEl.style.width = "${breite}px";
    await new Promise((r) => setTimeout(r, 500));
    return true;
  `);
  const ist = await cdp.evaluate<number>(`return app.workspace.rightSplit.containerEl.getBoundingClientRect().width;`);
  if (Math.abs(ist - breite) > 4) throw new Error(`Seitenleiste ${Math.round(ist)} statt ${breite} px breit`);
}

const rechteck = (cdp: Cdp, ausdruck: string): Promise<Rect | null> =>
  cdp.evaluate<Rect | null>(`const e = ${ausdruck}; if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 1 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;`);

// ---------------------------------------------------------------------------
// Standbilder
// ---------------------------------------------------------------------------

interface Stehend { name: string; mobil: boolean; hauptstelle: string; lage: Lage; run: (cdp: Cdp) => Promise<Rect> }

const STEHEND: Stehend[] = [
  {
    name: "seite", mobil: false, hauptstelle: ".diachronic-page-text", lage: "markiert",
    async run(cdp) {
      // 372 breit: der Dialog füllt dann die Fensterbreite und passt ganz in den Ausschnitt des ersten Store-Bildes.
      const box = await fenster(cdp, 372, 560);
      spur("Prüfseite öffnen");
      await cdp.evaluate(`app.commands.executeCommandById(${q(`${PLUGIN_ID}:review-page`)}); return true;`);
      await warte(cdp, `${SEITE}?.querySelector(".diachronic-page-sheet")`, "die Prüfseite öffnet nicht");
      await warte(cdp, `${SEITE}.textContent.includes(${q(`Review page — ${NOTIZ}`)}) && ${SEITE}.textContent.includes("2 open changes")`, "Titel oder Zahl der Prüfseite stimmen nicht");
      await warte(cdp, `${SEITE}.querySelector(".okit-redline-del")?.textContent.includes("Friday") && ${SEITE}.querySelector(".okit-redline-ins")?.textContent.includes("Saturday")`, "Streichung oder Unterstreichung fehlt");
      await sleep(400);
      await ganzImBild(cdp, box, `${SEITE}.querySelectorAll(".diachronic-inline button")`, 4, "Knöpfe ✓ und ✕");
      await sichtbar(cdp, box, ["Saturday", "Bring a chair.", "Come at four!"], SEITE);
      return box;
    },
  },
  {
    name: "vorher", mobil: false, hauptstelle: ".workspace-leaf.mod-active .cm-line", lage: "umgeschrieben",
    async run(cdp) {
      await fenster(cdp, 700, 560);
      const box = await bereichSetzen(cdp, 560, 420);
      await sichtbar(cdp, box, ["Party on Saturday.", "Bring a chair."], "app.workspace.activeLeaf.view.contentEl");
      const text = await rumpf(cdp);
      if (text.includes("{~~") || text.includes("{++")) throw new Error("im Vorher-Bild stehen schon Marken");
      return box;
    },
  },
  {
    name: "karten", mobil: false, hauptstelle: ".diachronic-review .okit-review-card", lage: "markiert",
    async run(cdp) {
      await fenster(cdp, 900, 840);
      await seitenleiste(cdp);
      await leistenBreite(cdp, 340);
      await warte(cdp, `${KARTEN}.length === 2`, "es stehen nicht zwei Karten");
      const box = await rechteck(cdp, ANSICHT);
      if (!box) throw new ZustandUnbekannt(`die Ansicht hat keine Fläche (HTML: ${await diagnose(cdp)})`);
      await ganzImBild(cdp, box, `${KARTEN}.flatMap((k) => [...k.querySelectorAll("button")])`, 6, "Knöpfe auf den Karten");
      await ganzImBild(cdp, box, `[...document.querySelectorAll(".diachronic-actions button")].filter((b) => !b.hidden)`, 10, "Knopfleiste");
      return box;
    },
  },
  {
    name: "kommentar", mobil: false, hauptstelle: ".diachronic-review .okit-review-card.is-comment", lage: "kommentiert",
    async run(cdp) {
      await fenster(cdp, 900, 980);
      await seitenleiste(cdp);
      await leistenBreite(cdp, 340);
      await warte(cdp, `${KARTEN}.length === 2 && document.querySelector(".diachronic-review .okit-review-card.is-comment")?.textContent.includes(${q(KOMMENTAR.text)})`, "Änderungs- oder Kommentarkarte fehlt");
      const box = await rechteck(cdp, ANSICHT);
      if (!box) throw new ZustandUnbekannt(`die Ansicht hat keine Fläche (HTML: ${await diagnose(cdp)})`);
      await ganzImBild(cdp, box, `document.querySelectorAll(".diachronic-review .okit-review-card.is-comment button")`, 2, "Knöpfe auf der Kommentarkarte");
      return box;
    },
  },
  {
    name: "staende", mobil: false, hauptstelle: ".diachronic-stands-selected", lage: "markiert",
    async run(cdp) {
      await fenster(cdp, 1000, 760);
      await staendeOeffnen(cdp);
      await leistenBreite(cdp, 440);
      const box = await rechteck(cdp, ANSICHT);
      if (!box) throw new ZustandUnbekannt(`die Ansicht hat keine Fläche (HTML: ${await diagnose(cdp)})`);
      await ganzImBild(cdp, box, `document.querySelectorAll(".diachronic-stands-bar button")`, 3, "Knöpfe zum gewählten Stand");
      return box;
    },
  },
  {
    name: "karten-mobil", mobil: true, hauptstelle: ".diachronic-review .okit-review-card", lage: "markiert",
    async run(cdp) {
      await seitenleiste(cdp);
      await warte(cdp, `${KARTEN}.length === 2`, "es stehen nicht zwei Karten");
      await ganzImBild(cdp, TELEFON, `${KARTEN}.flatMap((k) => [...k.querySelectorAll("button")])`, 6, "Knöpfe auf den Karten");
      return TELEFON;
    },
  },
  {
    name: "notiz-mobil", mobil: true, hauptstelle: ".workspace-leaf.mod-active .cm-line", lage: "umgeschrieben",
    async run(cdp) {
      await cdp.evaluate(`app.workspace.rightSplit.collapse(); app.workspace.leftSplit.collapse(); document.activeElement?.blur?.(); return true;`);
      await sleep(600);
      await sichtbar(cdp, TELEFON, ["Party on Saturday.", "Bring a chair."], "app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.contentEl");
      return TELEFON;
    },
  },
  {
    name: "notiz-marken-mobil", mobil: true, hauptstelle: ".workspace-leaf.mod-active .cm-line", lage: "markiert",
    async run(cdp) {
      await cdp.evaluate(`app.workspace.rightSplit.collapse(); app.workspace.leftSplit.collapse(); document.activeElement?.blur?.(); return true;`);
      await sleep(600);
      await sichtbar(cdp, TELEFON, ["Friday", "Saturday", "Bring a chair."], "app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.contentEl");
      return TELEFON;
    },
  },
  {
    name: "staende-mobil", mobil: true, hauptstelle: ".diachronic-stands-selected", lage: "markiert",
    async run(cdp) {
      await staendeOeffnen(cdp);
      await ganzImBild(cdp, TELEFON, `document.querySelectorAll(".diachronic-stands-bar button")`, 3, "Knöpfe zum gewählten Stand");
      return TELEFON;
    },
  },
  {
    name: "karte-kommentar-mobil", mobil: true, hauptstelle: ".diachronic-review .okit-review-card.is-comment", lage: "kommentiert",
    async run(cdp) {
      await seitenleiste(cdp);
      await warte(cdp, `${KARTEN}.length === 2 && document.querySelector(".diachronic-review .okit-review-card.is-comment")?.textContent.includes(${q(KOMMENTAR.text)})`, "Änderungs- oder Kommentarkarte fehlt");
      spur("zur ersten Karte rollen");
      await cdp.evaluate(`document.querySelector(".diachronic-review .okit-review-card").scrollIntoView({ block: "start" }); return true;`);
      await sleep(500);
      await ganzImBild(cdp, TELEFON, `[...document.querySelectorAll(".diachronic-review .okit-review-card")].slice(0, 2).flatMap((k) => [...k.querySelectorAll("button")])`, 5, "Knöpfe auf Änderungs- und Kommentarkarte");
      return TELEFON;
    },
  },
];

// ---------------------------------------------------------------------------
// Sequenzen für den Clip
// ---------------------------------------------------------------------------

type Klick = { key: string; x: number; y: number };

/** Echter Klick als Schritt, der seine Lage als Anteil am Ausschnitt festhält. */
function klickSchritt(cdp: Cdp, box: Rect, klicks: Klick[], key: string, finde: string, danach: () => Promise<void>): () => Promise<void> {
  return async () => {
    const p = await klickAuf(cdp, finde, key);
    const x = (p.x - box.x) / box.width;
    const y = (p.y - box.y) / box.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) throw new Error(`${key}: Klickziel liegt außerhalb des Ausschnitts`);
    klicks.push({ key, x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
    await zeigerWeg(cdp);
    await danach();
    await sleep(500);
  };
}

async function sequenzFahren(cdp: Cdp, name: string, box: Rect, schritte: Schritt[], klicks: Klick[], herkunft: Herkunft, stelle: string, pruefen: () => Promise<void>): Promise<string> {
  const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", inhalt: "erfundene Daten aus docs/images/fixture/listing", klicks };
  const scale = DICHTE / (await cdp.evaluate<number>("return window.devicePixelRatio;"));
  const ziel = join(OUT_DIR, name);
  const ergebnis = await aufnehmen(cdp, name, schritte, { outDir: ziel, modus: "schritt", clip: box, scale, anschlag: 0.08, vorhalt: 0.8, herkunft: herk });
  await pruefen();
  const schrift = await sequenzSchrift(cdp, stelle, ergebnis.pixel_je_css);
  return ergebnisSchreiben(ziel, { ...ergebnis, ...schrift });
}

async function standMarkiert(cdp: Cdp): Promise<void> {
  await warte(cdp, `(await app.vault.adapter.list(${q(`Diachronic/${DOC_ID}`)})).files.some((f) => f.includes("-marked-"))`, "der Stand „markiert“ fehlt");
}

/** „Mark changes“ aus der Befehlspalette, eine Änderung mit ✓ behalten, die andere mit ✕ verwerfen. */
async function entscheiden(cdp: Cdp, herkunft: Herkunft): Promise<string> {
  await fenster(cdp, CLIP_BREIT.breite, 480);
  const inhalt = await bereichSetzen(cdp, CLIP_BREIT.breite, CLIP_BREIT.hoehe);
  await zeigerWeg(cdp);
  spur("Befehlspalette öffnen");
  await tasteSenden(cdp, "Mod+p");
  if ((await pollUntil<boolean>(cdp, `return !!${PALETTE};`, 2000, 100)) !== true) await cdp.evaluate(`app.commands.executeCommandById("command-palette:open"); return true;`);
  await warte(cdp, PALETTE, "die Befehlspalette öffnet nicht");
  await cdp.send("Input.insertText", { text: "mark changes" });
  await warte(cdp, `${PALETTE}.querySelector(".suggestion-item")?.textContent.includes("Mark changes") && ${PALETTE}.querySelector(".suggestion-item").textContent.includes("Diachronic")`, "der Befehl „Diachronic: Mark changes“ steht nicht oben in der Palette");
  await sleep(500);
  const palette = await rechteck(cdp, PALETTE);
  if (!palette) throw new ZustandUnbekannt(`die Palette hat keine Fläche (HTML: ${await diagnose(cdp)})`);
  const box: Rect = { x: inhalt.x, y: Math.max(0, Math.min(inhalt.y, Math.floor(palette.y) - 8)), width: CLIP_BREIT.breite, height: CLIP_BREIT.hoehe };
  if (palette.y + palette.height > box.y + box.height || palette.x < box.x || palette.x + palette.width > box.x + box.width + 1) throw new Error("die Befehlspalette passt nicht in den Ausschnitt");

  const klicks: Klick[] = [];
  const KNOEPFE = `document.querySelectorAll(".workspace-leaf.mod-active .okit-critic-decisions button")`;
  const ZEILEN = "app.workspace.activeLeaf.view.contentEl";
  const schritte: Schritt[] = [
    {
      key: "Enter", kind: "key", target: "mark-changes", halt: 0.8,
      aktion: async () => {
        await tasteSenden(cdp, "Enter");
        await warte(cdp, `!${PALETTE} && ${KNOEPFE}.length === 4`, "nach „Mark changes“ stehen nicht zwei Paare ✓ ✕ im Text");
        await standMarkiert(cdp);
        await sleep(600);
        await ganzImBild(cdp, box, KNOEPFE, 4, "Knöpfe im Text");
        await sichtbar(cdp, box, ["Friday", "Saturday", "Bring a chair.", "diachronic · 2 entries"], ZEILEN);
      },
    },
    {
      key: "Accept", kind: "key", target: "friday", halt: 0.8,
      aktion: klickSchritt(cdp, box, klicks, "Accept", `document.querySelector(".workspace-leaf.mod-active .okit-critic-decide-accept")`, async () => {
        await warte(cdp, `${KNOEPFE}.length === 2 && !(${EDITOR}).getValue().split("%% diachronic:begin")[0].includes("{~~")`, "✓ hat die erste Änderung nicht angenommen");
      }),
    },
    {
      key: "Reject", kind: "key", target: "chair", halt: 0.8,
      aktion: klickSchritt(cdp, box, klicks, "Reject", `document.querySelector(".workspace-leaf.mod-active .okit-critic-decide-reject")`, async () => {
        await warte(cdp, `${KNOEPFE}.length === 0`, "✕ hat die zweite Änderung nicht verworfen");
      }),
    },
  ];
  return sequenzFahren(cdp, "entscheiden", box, schritte, klicks, herkunft, ".workspace-leaf.mod-active .cm-line", async () => {
    const ist = await rumpf(cdp);
    if (ist !== ERGEBNIS()) throw new Error(`Text nach ✓ und ✕ ist ${q(ist)}`);
    await sichtbar(cdp, box, ["Party on Saturday.", "Come at four!", "diachronic · 2 entries"], ZEILEN);
  });
}

/** Rückfall: dieselbe Geschichte mit den Karten in der Seitenleiste (Knopf „Mark changes“, „Accept“, „Reject“). */
async function entscheidenKarten(cdp: Cdp, herkunft: Herkunft): Promise<string> {
  await seitenleiste(cdp);
  let box: Rect | null = null;
  let hoehe = 560;
  for (let i = 0; i < 3; i++) {
    await fenster(cdp, 900, hoehe);
    await leistenBreite(cdp, CLIP_SCHMAL.breite);
    box = await rechteck(cdp, ANSICHT);
    if (!box) throw new ZustandUnbekannt(`die Ansicht hat keine Fläche (HTML: ${await diagnose(cdp)})`);
    if (Math.abs(box.height - CLIP_SCHMAL.hoehe) <= 2) break;
    hoehe += Math.round(CLIP_SCHMAL.hoehe - box.height);
  }
  if (!box || Math.abs(box.height - CLIP_SCHMAL.hoehe) > 2 || box.width > 438) throw new Error(`Ausschnitt ${box?.width} × ${box?.height} statt höchstens 438 × ${CLIP_SCHMAL.hoehe}`);
  const fest = box;
  await zeigerWeg(cdp);
  const klicks: Klick[] = [];
  const knopf = (text: string): string => `[...document.querySelectorAll(".diachronic-actions button")].find((b) => b.textContent === ${q(text)})`;
  const schritte: Schritt[] = [
    {
      key: "Mark changes", kind: "key", target: "mark-changes", halt: 0.8,
      aktion: klickSchritt(cdp, fest, klicks, "Mark changes", knopf("Mark changes"), async () => {
        await warte(cdp, `${KARTEN}.length === 2`, "nach „Mark changes“ stehen nicht zwei Karten");
        await standMarkiert(cdp);
        await ganzImBild(cdp, fest, `[${KARTEN}[0].querySelector(".okit-review-accept")]`, 1, "„Accept“ der ersten Karte");
      }),
    },
    {
      key: "Accept", kind: "key", target: "friday", halt: 0.8,
      aktion: klickSchritt(cdp, fest, klicks, "Accept", `${KARTEN}[0]?.querySelector(".okit-review-accept")`, async () => {
        await warte(cdp, `${KARTEN}.length === 1`, "„Accept“ hat die erste Änderung nicht angenommen");
        await ganzImBild(cdp, fest, `[${KARTEN}[0].querySelector(".okit-review-reject")]`, 1, "„Reject“ der zweiten Karte");
      }),
    },
    {
      key: "Reject", kind: "key", target: "chair", halt: 0.8,
      aktion: klickSchritt(cdp, fest, klicks, "Reject", `${KARTEN}[0]?.querySelector(".okit-review-reject")`, async () => {
        await warte(cdp, `${KARTEN}.length === 0 && document.querySelector(".diachronic-review .okit-review-empty")`, "„Reject“ hat die zweite Änderung nicht verworfen");
      }),
    },
  ];
  return sequenzFahren(cdp, "entscheiden-karten", fest, schritte, klicks, herkunft, ".diachronic-review .okit-review-empty", async () => {
    const ist = await rumpf(cdp);
    if (ist !== ERGEBNIS()) throw new Error(`Text nach „Accept“ und „Reject“ ist ${q(ist)}`);
  });
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

/** Die riskanten Aufnahmen zuerst (Knöpfe im Text, Prüfseite), die mobilen zuletzt (Umschalten lädt Obsidian neu). */
const STANDARD = ["entscheiden", "seite", "vorher", "karten", "kommentar", "staende", "karten-mobil", "notiz-mobil", "notiz-marken-mobil", "karte-kommentar-mobil", "staende-mobil"];
const ALLE = ["entscheiden", "seite", "vorher", "karten", "kommentar", "staende", "entscheiden-karten", "karten-mobil", "notiz-mobil", "notiz-marken-mobil", "karte-kommentar-mobil", "staende-mobil"];

async function main(): Promise<void> {
  if (argv.includes("--list")) {
    console.log(`standard: ${STANDARD.join(",")}\nnur mit --only: ${ALLE.filter((n) => !STANDARD.includes(n)).join(",")}`);
    return;
  }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9222) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz, nie 9222).");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => !ALLE.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${ALLE.join(", ")}`);
  const dran = nur ? ALLE.filter((n) => nur.includes(n)) : STANDARD;
  const vault = stagingVaultDir(REPO_NAME);
  if (!existsSync(join(vault, ".obsidian"))) throw new Error(`${vault} fehlt: erst npm run shots -- --setup`);
  requireEigenerBuild(join(vault, ".obsidian", "plugins", PLUGIN_ID, "main.js"), join(cwd(), "main.js"));

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (!c) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };

  installiereAbbruch();
  let cdp = await haenge();
  let mobil = false;
  let fehler = 0;
  const herkunft = await herkunftAus(cdp, cwd(), PLUGIN_ID);
  // Vorwerte, damit der Vault am Ende wieder so steht wie vorher.
  const vorher = await cdp.evaluate<{ plugin: Record<string, unknown>; obsidian: Record<string, unknown> }>(`
    return { plugin: JSON.parse(JSON.stringify(${PLUGIN}.settings)), obsidian: Object.fromEntries(${q(OBSIDIAN_WERTE)}.map((k) => [k, app.vault.getConfig(k) ?? null])) };
  `);
  const bereit = async (): Promise<void> => {
    await cdp.evaluate(`
      for (const [k, v] of [["showRibbon", false], ["propertiesInDocument", "hidden"], ["readableLineLength", false], ["showInlineTitle", true], ["spellcheck", false]]) app.vault.setConfig(k, v);
      return true;
    `);
    await dunkelBereit(cdp, { zoom: 1 });
  };

  await mitAufraeumen(async () => {
    for (const name of dran) {
      try {
        console.log(`  … ${name}`);
        const v = STEHEND.find((x) => x.name === name);
        if (v?.mobil && !mobil) {
          mobil = true;
          cdp = await mobilEin(cdp, haenge, { dichte: 4, breite: TELEFON.width, hoehe: TELEFON.height });
        }
        await bereit();
        if (name === "entscheiden") {
          await frisch(cdp, "umgeschrieben", "inline");
          console.log(`  ✓ ${await entscheiden(cdp, herkunft)}`);
          continue;
        }
        if (name === "entscheiden-karten") {
          await frisch(cdp, "umgeschrieben", "cards");
          console.log(`  ✓ ${await entscheidenKarten(cdp, herkunft)}`);
          continue;
        }
        if (!v) throw new Error("Motiv ohne Rezept");
        await frisch(cdp, v.lage, "cards");
        const motiv: Motiv<Cdp> = {
          name, mobil: v.mobil, hauptstelle: v.hauptstelle,
          async run(c) {
            await zeigerWeg(c);
            const box = await v.run(c);
            await zeigerWeg(c);
            await sleep(500);
            await clearNotices(c);
            spur("Bild aufnehmen");
            return box;
          },
        };
        console.log(`  ✓ ${await nimmMotiv(cdp, motiv, { outDir: OUT_DIR, dichte: v.mobil ? 4 : DICHTE, herkunft })}`);
      } catch (e) {
        fehler++;
        console.log(`  ✗ ${name}: ${(e as Error).message}\n    letzter Schritt: ${letzterSchritt}`);
        if (e instanceof ZustandUnbekannt) throw e;
      }
    }
  }, async () => {
    try {
      spur("Aufräumen");
      if (mobil) { await mobilAus(cdp); cdp = await haenge(); }
      await seitenfensterZu(cdp);
      await cdp.evaluate(`const f = app.vault.getAbstractFileByPath(${q(PFAD)}); if (f) await app.vault.delete(f, true); return true;`);
      await setzeZurueck(cdp);
      await cdp.evaluate(`
        const p = ${PLUGIN};
        Object.assign(p.settings, ${q(vorher.plugin)});
        await p.saveSettings();
        for (const [k, v] of Object.entries(${q(vorher.obsidian)})) app.vault.setConfig(k, v ?? undefined);
        document.getElementById("listing-ohne-rand")?.remove();
        app.updateTheme();
        app.workspace.trigger("css-change");
        return true;
      `);
    } catch (e) {
      fehler++;
      console.log(`  ✗ Vault steht nicht wieder wie vorher: ${(e as Error).message}`);
    }
    cdp.close();
  }, "Vault zurückstellen");
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
