/**
 * GUI-Smoke — fährt die Prüfpunkte S1–S39 aus docs/SMOKE.md gegen ein LAUFENDES Obsidian (CORE-TEST-02 b).
 * Kein Fake-Server nötig: Diachronic spricht mit keinem Dienst; alle Zustände entstehen aus dem Fixture-Vault.
 *
 * ## Zweitinstanz (der richtige Ort für diesen Lauf — eigenes Profil, eigener Port)
 *
 * Die Texte prüft der Treiber in beiden Sprachen (EN/DE), weil `bereiteInstanzVor(sprache: "en")` die Oberfläche erst nach einem Neuladen umstellt; `--lang=en-US` beim Start stellt Englisch sofort ein (gemessen 2026-10-21).
 * Der Port ist PFLICHT (`--port <n>`, dokumentierter Wert dieses Rezepts: 9371); der Treiber hat keinen Default.
 * Reihenfolge laut obsidian-plugins/AGENTS.md § Staging-Vaults (a)–(c):
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=diachronic PORT=9371` (Port als Vorschlag, jeder freie geht).
 *
 * Besonderheiten dieses Treibers (aus dem früheren Rezept übernommen):
 *   Setup (`--setup`): Vault aus fixtures/vault/
 *   Gegenprobe (`--only S34`): nur die Gruppen mit diesen Punkten, z. B. gegen einen älteren Build; die übrigen zählen als nicht gemessen
 *
 * Bilanz in vier Zuständen (CORE-TEST-19, `createBilanz`): Nenner ist `PUNKTE`; ein nie aufgezeichneter Punkt zählt als
 * „nichts gemessen“. Exit 1 bei Rot oder nichts gemessen, 2 bei Abbruch.
 *
 * Ein Treiber setzt jeden Zustand, den er anlegt, VOR dem Lauf zurück (Notizen, Stände, Einstellungen, Ansicht) und nach dem Lauf
 * noch einmal. Gemessen wird im eigenen Staging-Vault (`stagingVaultDir("diachronic")`), nie im Arbeits-Vault.
 * Hinweis: DOM-Prüfungen sind kein Layout-Beweis — wie die Seitenleiste aussieht, zeigen die Bilder in docs/images/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Cdp, attachTo, beimAbbruch, bereiteInstanzVor, clearNotices, closeExtraLeaves, istAbgebrochen, notices, pollUntil, rechtsklickMenue, requireVisible, schliesseDialog, schliesseMenue } from "../../../tools/obsidian-cdp/cdp.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { resolveAll } from "../src/vendor/kit/critic-markup.js";
import { stampedName } from "../src/vendor/kit/rotation.js";
import { applyLetterEdits, LETTER_BODY } from "./fixture-lib.js";

import { EDITOR, EINGANG, EXAMPLE, FIXTURE_DIR, KARTEN, LETTER, LETTER_COPY, PLUGIN_ID, REPO_NAME, REPO_ROOT, TABLE, baueStagingVault, bestaetige, befehl, datei, docIdAus, editorText, ersterStand, fixtureText, kartenIds, klickeKnopf, klickeStand, kommentiere, oeffne, oeffneAnsicht, ordnerInhalt, q, schreibe, setzeEditorText, setzeZurueck, sleep, standDateien, warte, FREMDE } from "./smoke-lib.js";

/** Soll-Liste aller Prüfpunkte (der Nenner der Bilanz). */
const PUNKTE = [
  "S1 Befehle registriert",
  "S2 Eingang festhalten: Felder und Stand-Datei",
  "S3 Änderungen markieren: drei Marken, Block, Rundlauf",
  "S4 Prüfliste zeigt drei Karten",
  "S5 Annehmen schreibt und baut neu",
  "S6 Ablehnen ohne Doppel-Leerzeichen",
  "S7 Kommentar an Änderung und Antwort im Faden",
  "S8 Erledigt klappt ein, Text bleibt",
  "S9 Stände-Tab listet Stände nach Runde",
  "S10 Diff-Modal zeigt Löschung und Einfügung",
  "S11 Wiederherstellen legt vorher einen Stand an",
  "S12 Zurückschicken zählt die Runde hoch",
  "S13 Rücklauf bietet die Übernahme an und übernimmt",
  "S14 Freigeben verweigert bei offenen Änderungen",
  "S15 Freigeben schreibt v1 und entfernt Kommentare",
  "S16 Editor-Marken tragen die Kit-Klassen und die Form",
  "S17 Lesemodus schreibt über vault.process",
  "S18 Tabellenzelle markiert, Zeilenaufbau abgelehnt",
  "S19 Einstellungen: Hilfe-Zeile zuerst, Name gespeichert",
  "S20 Stand-Datei ist als Markdown harmlos",
  "S21 Fremde Zeile in einer Stand-Datei wird gemeldet",
  "S22 Stand festhalten legt einen benannten Anker an",
  "S23 Ausschluss wird einmal angeboten",
  "S24 Metadaten-Block ist im Live Preview gefaltet",
  "S25 Fremder Faden lässt sich erledigen und wieder öffnen",
  "S26 Jeder Stand hat eine Commit-Notiz mit Eigenschaften und aufgelöstem Link",
  "S27 Annehmen nach Wechsel in den Lesemodus schreibt, mit Kit-Stand davor",
  "S28 Stände anderer Plugins: gelistet, nur ansehbar, nichts geschrieben",
  "S29 Strg+Z nimmt genau das Annehmen bzw. das Kommentieren zurück, die Schreibmarke bleibt",
  "S30 Abgelehnter Kommentar: die Frage kommt mit dem getippten Text wieder",
  "S31 Kontextmenü bietet den Kommentar, ein unlesbarer Stand steht in der Einzahl",
  "S32 Die Befehle zur Notiz stehen als Knöpfe über den Karten",
  "S33 Zurückschicken fragt nach der Form: Esc zählt keine Runde, PDF legt eine PDF-Datei ab",
  "S34 Leseansicht zeichnet die Marken ohne Begrenzer, die Datei bleibt gleich",
  "S35 Annehmen, das nicht gesichert wird, meldet sich mit der Notiz",
  "S36 Stand-Datei zeigt keinem Vorlagen-Werkzeug eine öffnende Marke",
  "S37 Kodas Vorschlag mit einer Abfrage wird abgelehnt",
  "S38 Übernahme, die nicht gesichert wird, behält die zurückgekommene Datei",
  "S39 Name und Fassung aus der zurückgekommenen Datei bleiben in der Notiz Text",
] as const;
const { record, unmeasured, abschluss } = createBilanz({ punkte: PUNKTE });

// ───────────────────────── Prüfpunkte ─────────────────────────

/** Gemeinsamer Zustand der Punkte S2–S12 (ein Brief, der durch die Runde geht). */
const lauf = { docId: "", original: "", bearbeitet: "" };

async function s1(cdp: Cdp): Promise<void> {
  const ids = await cdp.evaluate<string[]>(`return Object.keys(app.commands.commands).filter((k) => k.startsWith("diachronic:"));`);
  const soll = ["open-view", "hold-incoming", "save-stand", "mark-changes", "comment", "send", "take-over", "release", "accept-next", "reject-next"].map((x) => `diachronic:${x}`);
  const fehlt = soll.filter((id) => !ids.includes(id));
  record("S1 Befehle registriert", fehlt.length === 0, `registriert: ${ids.length}${fehlt.length ? `, fehlt: ${fehlt.join(", ")}` : ""}`);
}

async function s2(cdp: Cdp): Promise<void> {
  await oeffne(cdp, LETTER, LETTER_BODY);
  await befehl(cdp, "diachronic:hold-incoming");
  const ok = await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  const text = await editorText(cdp);
  lauf.docId = docIdAus(text);
  lauf.original = text;
  const { dateien, ms } = lauf.docId ? await ersterStand(cdp, lauf.docId) : { dateien: [], ms: 0 };
  const felder = /diachronic-round: 1\n/.test(text) && /diachronic-status: in-review\n/.test(text) && /diachronic-participants: \[Johannes\]\n/.test(text);
  record("S2 Eingang festhalten: Felder und Stand-Datei", ok && felder && dateien.length === 1 && /^r1-incoming-[0-9a-f]+\.md$/.test(dateien[0] ?? ""),
    `Kennung ${lauf.docId || "—"}, Felder ${String(felder)}, Stand-Dateien ${JSON.stringify(dateien)} nach ${ms} ms, Text unverändert ab Frontmatter ${String(text.endsWith(LETTER_BODY))}`);
}

async function s3(cdp: Cdp): Promise<void> {
  const text = lauf.original;
  const body = text.slice(text.length - LETTER_BODY.length);
  lauf.bearbeitet = text.replace(body, applyLetterEdits(body));
  await setzeEditorText(cdp, lauf.bearbeitet);
  await befehl(cdp, "diachronic:mark-changes");
  const ok = await warte(cdp, `(${EDITOR}).getValue().includes("%% diachronic:begin")`);
  const nach = await editorText(cdp);
  const zone = nach.slice(nach.indexOf("%% diachronic:begin"));
  const koerper = nach.slice(0, nach.indexOf("%% diachronic:begin")).replace(/\n$/, "");
  const marken = { sub: (koerper.match(/\{~~/g) ?? []).length, ins: (koerper.match(/\{\+\+/g) ?? []).length, del: (koerper.match(/\{--/g) ?? []).length };
  const eintraege = zone.split("\n").filter((l) => l.startsWith('{"id"')).length;
  const annehmen = resolveAll(koerper, "accept") === lauf.bearbeitet;
  const ablehnen = resolveAll(koerper, "reject") === lauf.original;
  record("S3 Änderungen markieren: drei Marken, Block, Rundlauf", ok && marken.sub === 1 && marken.ins === 1 && marken.del === 1 && eintraege === 3 && annehmen && ablehnen,
    `Marken ersetzen/einfügen/löschen ${marken.sub}/${marken.ins}/${marken.del}, Einträge ${eintraege}, alle annehmen = Text ${String(annehmen)}, alle ablehnen = Eingang ${String(ablehnen)}`);
}

/** Nach S2 und S3 gibt es zwei Stände (Eingang, markiert): je einer Commit-Notiz im Unterordner des Stände-Ordners. */
async function s26(cdp: Cdp): Promise<void> {
  const ordner = "Stand notes";
  const liste = async (): Promise<string[]> => cdp.evaluate<string[]>(`const a = app.vault.adapter; return (await a.exists(${q(ordner)})) ? (await a.list(${q(ordner)})).files.sort() : [];`);
  // Die Notiz des zweiten Standes entsteht kurz nach dem Befehl: erst warten, bis beide da sind (gemessen 2026-11-16: ein Lauf las nur die erste und war rot, die Wiederholung grün).
  await warte(cdp, `(await app.vault.adapter.exists(${q(ordner)})) && (await app.vault.adapter.list(${q(ordner)})).files.length >= 2`, 6000);
  const dateien = await liste();
  type Lesung = { fm: Record<string, unknown> | null; links: string[]; aufgeloest: string[] } | null;
  const lies = (pfad: string): Promise<Lesung> => cdp.evaluate<Lesung>(`const f = app.vault.getAbstractFileByPath(${q(pfad)}); const c = f ? app.metadataCache.getFileCache(f) : null; return c ? { fm: c.frontmatter ?? null, links: (c.frontmatterLinks ?? []).map((l) => l.link), aufgeloest: Object.keys(app.metadataCache.resolvedLinks[${q(pfad)}] ?? {}) } : null;`);
  await warte(cdp, `${q(dateien[0] ?? "")} !== "" && app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(${q(dateien[0] ?? "")}))?.frontmatter`);
  await sleep(500);
  const lesungen = await Promise.all(dateien.map(async (d) => ({ d, l: await lies(d) })));
  const anlaesse: string[] = [];
  let eigenschaftenOk = dateien.length === 2;
  let linkOk = dateien.length === 2;
  for (const { d, l } of lesungen) {
    const fm = l?.fm ?? {};
    const kennung = d.slice(ordner.length + 1).replace(/\.md$/, "");
    anlaesse.push(String(fm["diachronic-commit-reason"] ?? "—"));
    if (!(fm["diachronic-commit"] === kennung && fm["diachronic-commit-author"] === "Johannes" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(String(fm["diachronic-commit-time"])) && /(Round|Runde) 1/.test(String(fm["diachronic-commit-message"])) && fm["diachronic-commit-round"] === 1 && !("diachronic-id" in fm))) eigenschaftenOk = false;
    if (!(l && l.links.includes("Brief an Frau Berger") && l.aufgeloest.includes(LETTER))) linkOk = false;
  }
  anlaesse.sort();
  // Umbenennen führt den Link nach (Obsidian schreibt Links in Eigenschaften um), dann zurück.
  let folgt = false;
  let zurueck = false;
  const erste = dateien[0] ?? "";
  try {
    await cdp.evaluate(`const f = app.vault.getAbstractFileByPath(${q(LETTER)}); await app.fileManager.renameFile(f, "Brief umbenannt.md"); return true;`);
    folgt = await warte(cdp, `(await app.vault.adapter.read(${q(erste)})).includes("[[Brief umbenannt]]")`, 8000);
  } finally {
    await cdp.evaluate(`const f = app.vault.getAbstractFileByPath("Brief umbenannt.md"); if (f) await app.fileManager.renameFile(f, ${q(LETTER)}); return true;`);
    zurueck = await warte(cdp, `(await app.vault.adapter.read(${q(erste)})).includes("[[Brief an Frau Berger]]")`, 8000);
  }
  record("S26 Jeder Stand hat eine Commit-Notiz mit Eigenschaften und aufgelöstem Link",
    eigenschaftenOk && linkOk && JSON.stringify(anlaesse) === JSON.stringify(["incoming", "marked"]) && folgt && zurueck,
    `Dateien ${dateien.length} (${anlaesse.join(", ")}), Eigenschaften ${String(eigenschaftenOk)}, Link in der Eigenschaft gelesen und aufgelöst ${String(linkOk)}, Umbenennen führt den Link nach ${String(folgt)}, zurück ${String(zurueck)}`);
}

async function s4(cdp: Cdp): Promise<void> {
  await oeffneAnsicht(cdp, "review");
  const ok = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-change")).length === 3`);
  const info = await cdp.evaluate<{ n: number; kopf: string }>(`return { n: ${KARTEN}.filter((c) => c.classList.contains("is-change")).length, kopf: (document.querySelector(".diachronic-review .okit-review-count") || {}).textContent || "" };`);
  record("S4 Prüfliste zeigt drei Karten", ok && info.n === 3 && /^3 (open changes|offene Änderungen)$/.test(info.kopf), `Karten ${info.n}, Kopfzeile „${info.kopf}“`);
}

async function s5(cdp: Cdp): Promise<void> {
  const vorher = await kartenIds(cdp);
  await klickeKnopf(cdp, ".diachronic-review .okit-review-accept", 0);
  const ok = await warte(cdp, `${KARTEN}.length === ${vorher.length - 1}`);
  const text = await editorText(cdp);
  const rest = await kartenIds(cdp);
  const zustand = /"state":"accepted"/.test(text);
  const koerperS5 = text.slice(0, text.indexOf("%% diachronic:begin"));
  record("S5 Annehmen schreibt und baut neu", ok && koerperS5.includes("wir wollen Ihnen mitteilen") && !koerperS5.includes("{~~möchten") && zustand && rest.length === vorher.length - 1,
    `Karten ${vorher.length} → ${rest.length}, Text „wir wollen Ihnen“ ${String(text.includes("wir wollen Ihnen mitteilen"))}, Eintrag accepted ${String(zustand)}`);
}

async function s6(cdp: Cdp): Promise<void> {
  const vorher = (await kartenIds(cdp)).length;
  await klickeKnopf(cdp, ".diachronic-review .okit-review-reject", 0); // die Einfügung „um 19 Uhr “
  const ok = await warte(cdp, `${KARTEN}.length === ${vorher - 1}`);
  const text = await editorText(cdp);
  const koerper = text.slice(0, text.indexOf("%% diachronic:begin"));
  record("S6 Ablehnen ohne Doppel-Leerzeichen", ok && koerper.includes("am 14. November stattfindet.") && !/ {2}/.test(koerper) && !koerper.includes("{++"),
    `Satz „am 14. November stattfindet.“ ${String(koerper.includes("am 14. November stattfindet."))}, Doppel-Leerzeichen ${String(/ {2}/.test(koerper))}`);
}

async function s7(cdp: Cdp): Promise<void> {
  await klickeKnopf(cdp, ".diachronic-review .okit-review-comment", 0); // an der Löschung
  const dialog = await kommentiere(cdp, "Ist das nötig?");
  const ok = dialog && (await warte(cdp, `(${EDITOR}).getValue().includes("{>>Johannes: Ist das nötig?<<}")`));
  const ok2 = ok && (await warte(cdp, `document.querySelector(".diachronic-review .okit-review-card.is-comment")`));
  await klickeKnopf(cdp, ".diachronic-review .okit-review-reply", 0);
  const dialog2 = await kommentiere(cdp, "Nein, weg damit.");
  const text = await warte(cdp, `(${EDITOR}).getValue().includes("{>>Johannes: Ist das nötig?<<}{>>Johannes: Nein, weg damit.<<}")`) ? await editorText(cdp) : await editorText(cdp);
  const hinterLoeschung = /\{-- dringend--\}\{>>Johannes: Ist das nötig\?<<\}/.test(text);
  record("S7 Kommentar an Änderung und Antwort im Faden", ok2 && dialog2 && hinterLoeschung && text.includes("{>>Johannes: Ist das nötig?<<}{>>Johannes: Nein, weg damit.<<}"),
    `Kommentar hinter der Marke (nicht in ihr) ${String(hinterLoeschung)}, Antwort lückenlos ${String(text.includes("{>>Johannes: Ist das nötig?<<}{>>Johannes: Nein, weg damit.<<}"))}`);
}

async function s8(cdp: Cdp): Promise<void> {
  const vorher = await editorText(cdp);
  const koerper = (t: string): string => t.slice(0, t.indexOf("%% diachronic:begin"));
  await klickeKnopf(cdp, ".diachronic-review .okit-review-resolve", 0);
  const ok = await warte(cdp, `document.querySelector(".diachronic-review .okit-review-card.is-resolved")`);
  const nach = await editorText(cdp);
  record("S8 Erledigt klappt ein, Text bleibt", ok && koerper(nach) === koerper(vorher) && /"state":"resolved"/.test(nach), `eingeklappt ${String(ok)}, Körper unverändert ${String(koerper(nach) === koerper(vorher))}, Eintrag resolved ${String(/"state":"resolved"/.test(nach))}`);
}

async function s9(cdp: Cdp): Promise<void> {
  await oeffneAnsicht(cdp, "stands");
  const ok = await warte(cdp, `document.querySelectorAll(".diachronic-stands .okit-vlist-row").length >= 1`);
  const info = await cdp.evaluate<{ zeilen: string[]; gruppen: string[] }>(`return { zeilen: Array.from(document.querySelectorAll(".diachronic-stands .okit-vlist-label")).map((e) => e.textContent), gruppen: Array.from(document.querySelectorAll(".diachronic-stands .okit-vlist-group")).map((e) => e.textContent) };`);
  record("S9 Stände-Tab listet Stände nach Runde", ok && info.gruppen.some((g) => /^(Round|Runde) 1$/.test(g)) && info.zeilen.some((z) => /(Round 1 – incoming|Runde 1 – Eingang)/.test(z)), `Zeilen ${JSON.stringify(info.zeilen)}, Gruppen ${JSON.stringify(info.gruppen)}`);
}

async function s10(cdp: Cdp): Promise<void> {
  await klickeStand(cdp, EINGANG);
  await warte(cdp, `document.querySelector(".diachronic-stands-bar button")`);
  await klickeKnopf(cdp, ".diachronic-stands-bar button", 0); // mit aktuellem Text vergleichen
  const ok = await warte(cdp, `document.querySelector(".diachronic-diff .diachronic-diff-body")`);
  const info = await cdp.evaluate<{ del: number; ins: number; titel: string }>(`const m = document.querySelector(".diachronic-diff"); return { del: m ? m.querySelectorAll("del").length : 0, ins: m ? m.querySelectorAll("ins").length : 0, titel: m ? (m.querySelector(".modal-title") || {}).textContent || "" : "" };`);
  await schliesseDialog(cdp).catch(() => undefined);
  record("S10 Diff-Modal zeigt Löschung und Einfügung", ok && info.del >= 1 && info.ins >= 1, `<del> ${info.del}, <ins> ${info.ins}, Titel „${info.titel}“`);
}

async function s11(cdp: Cdp): Promise<void> {
  const vorher = (await standDateien(cdp, lauf.docId)).length;
  await klickeStand(cdp, EINGANG);
  await warte(cdp, `document.querySelector(".diachronic-stands-bar .mod-warning")`);
  await klickeKnopf(cdp, ".diachronic-stands-bar .mod-warning", 0);
  const bestaetigt = await bestaetige(cdp);
  const ok = bestaetigt && (await warte(cdp, `!(${EDITOR}).getValue().includes("%% diachronic:begin")`));
  const nach = await standDateien(cdp, lauf.docId);
  const text = await editorText(cdp);
  const gesichert = (await Promise.all(nach.map((f) => datei(cdp, `Diachronic/${lauf.docId}/${f}`)))).some((raw) => raw !== null && raw.includes("Ist das nötig?"));
  record("S11 Wiederherstellen legt vorher einen Stand an", ok && nach.length === vorher + 2 && text === lauf.original && gesichert,
    `Stände ${vorher} → ${nach.length} (der überschriebene Text und der zurückgeholte Eingang als neue Basis), Text = Eingang ${String(text === lauf.original)}, überschriebener Stand (mit Kommentar) gesichert ${String(gesichert)}`);
}

/** Die Frage beim Zurückschicken: Hauptknopf „Notiz“, daneben das PDF. */
const FORM_NOTIZ = ".modal-container .modal-button-container .mod-cta";
const FORM_PDF = ".modal-container .modal-button-container button:not(.mod-cta)";

async function s12(cdp: Cdp): Promise<void> {
  // Der Brief steht wieder auf dem Eingang; neu überarbeiten, markieren, zurückschicken. Das Teilen-Blatt gibt es hier nicht: Ersatz stillgelegt.
  await setzeEditorText(cdp, lauf.bearbeitet);
  await befehl(cdp, "diachronic:mark-changes");
  await warte(cdp, `(${EDITOR}).getValue().includes("%% diachronic:begin")`);
  await cdp.evaluate(`window.__diachronicSaved = { open: app.openWithDefaultApp, canShare: navigator.canShare, share: navigator.share }; app.openWithDefaultApp = async () => {}; navigator.canShare = () => false; return true;`);
  try {
    await befehl(cdp, "diachronic:send");
    // Seit obsidian-kit 0.170.0 fragt „Zurückschicken“ nach der Form; der Hauptknopf ist die Notiz.
    if (!(await bestaetige(cdp, FORM_NOTIZ))) throw new Error("Die Frage nach der Form (Notiz oder PDF) kam nicht");
    const ok = await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-round: 2")`);
    await sleep(500);
    const text = await editorText(cdp);
    const dateien = await standDateien(cdp, lauf.docId);
    const export_ = await datei(cdp, `.diachronic-export/${LETTER}`);
    record("S12 Zurückschicken zählt die Runde hoch", ok && dateien.some((f) => f.startsWith("r2-outgoing-")) && export_ !== null && export_ === text,
      `Runde 2 im Frontmatter ${String(ok)}, Ausgangsstand ${String(dateien.some((f) => f.startsWith("r2-outgoing-")))}, Export-Datei = Notiz ${String(export_ === text)}`);
  } finally {
    await cdp.evaluate(`const s = window.__diachronicSaved; if (s) { app.openWithDefaultApp = s.open; navigator.canShare = s.canShare; } delete window.__diachronicSaved; return true;`);
  }
}

async function s13(cdp: Cdp): Promise<void> {
  const gesendet = await editorText(cdp);
  const zurueck = gesendet.replace("diachronic-round: 2", "diachronic-round: 3").replace("Sehr geehrte Frau Berger,", "Sehr geehrte Frau Berger,{>>Anna: bitte auch Herrn Müller einladen<<}");
  await clearNotices(cdp);
  await cdp.evaluate(`await app.vault.create(${q(LETTER_COPY)}, ${q(zurueck)}); return true;`);
  const angeboten = await warte(cdp, `document.querySelector(".notice .okit-notice button")`, 10000);
  const knopf = await cdp.evaluate<string>(`const b = document.querySelector(".notice .okit-notice button"); return b ? b.textContent : "";`);
  if (angeboten) await bild(cdp, "s13-hinweis");
  if (angeboten) await cdp.evaluate(`document.querySelector(".notice .okit-notice button").click(); return true;`);
  const bestaetigt = angeboten && (await bestaetige(cdp));
  const ok = bestaetigt && (await warte(cdp, `(${EDITOR}).getValue().includes("{>>Anna: bitte auch Herrn Müller einladen<<}")`));
  await sleep(600);
  const kopieWeg = await cdp.evaluate<boolean>(`return app.vault.getAbstractFileByPath(${q(LETTER_COPY)}) === null;`);
  const dateien = await standDateien(cdp, lauf.docId);
  record("S13 Rücklauf bietet die Übernahme an und übernimmt", ok && /^(Take over as round 3|Als Runde 3 übernehmen)$/.test(knopf) && kopieWeg && dateien.some((f) => f.startsWith("r3-incoming-")),
    `Angebot „${knopf}“, Notiz übernommen ${String(ok)}, Kopie im Papierkorb ${String(kopieWeg)}, Eingangsstand Runde 3 ${String(dateien.some((f) => f.startsWith("r3-incoming-")))}`);
}

async function s14(cdp: Cdp): Promise<void> {
  const text = "---\ndiachronic-id: freigabeoffen\ndiachronic-round: 1\ndiachronic-status: in-review\n---\nText {++neu++} hier\n";
  await oeffne(cdp, "Freigabe offen.md", text);
  await clearNotices(cdp);
  await befehl(cdp, "diachronic:release");
  await sleep(700);
  const meldung = await notices(cdp);
  const dialog = await cdp.evaluate<boolean>(`return document.querySelector(".modal-container .modal-button-container") !== null;`);
  const nach = await editorText(cdp);
  record("S14 Freigeben verweigert bei offenen Änderungen", /(still open|noch offen)/.test(meldung) && !dialog && nach === text && !nach.includes("diachronic-version"), `Meldung „${meldung}“, Dialog ${String(dialog)}, Notiz unverändert ${String(nach === text)}`);
}

async function s15(cdp: Cdp): Promise<void> {
  const text = "---\ndiachronic-id: freigabefrei\ndiachronic-round: 1\ndiachronic-status: in-review\n---\nEin {==Satz==}{>>Johannes: ok<<} bleibt.\n";
  await oeffne(cdp, "Freigabe frei.md", text);
  await befehl(cdp, "diachronic:release");
  const bestaetigt = await bestaetige(cdp);
  const ok = bestaetigt && (await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-version: v1")`));
  await sleep(500);
  const nach = await editorText(cdp);
  const dateien = await standDateien(cdp, "freigabefrei");
  record("S15 Freigeben schreibt v1 und entfernt Kommentare", ok && nach.includes("diachronic-status: released") && nach.includes("Ein Satz bleibt.") && !nach.includes("{>>") && dateien.some((f) => f.includes("-release-")) && dateien.some((f) => f.includes("-manual-")),
    `v1 ${String(ok)}, Status released ${String(nach.includes("diachronic-status: released"))}, Kommentar entfernt ${String(!nach.includes("{>>"))}, Stände ${JSON.stringify(dateien)}`);
}

async function s16(cdp: Cdp): Promise<void> {
  await oeffne(cdp, EXAMPLE, fixtureText(EXAMPLE), "source");
  const ok = await warte(cdp, `document.querySelector(".workspace-leaf.mod-active .cm-content .okit-critic-ins")`);
  const info = await cdp.evaluate<{ ins: number; del: number; hl: number; com: number; insDeko: string; delDeko: string }>(`
    const c = document.querySelector(".workspace-leaf.mod-active .cm-content");
    const n = (s) => c ? c.querySelectorAll(s).length : 0;
    const deko = (s) => { const e = c && c.querySelector(s); return e ? getComputedStyle(e).textDecorationLine : ""; };
    return { ins: n(".okit-critic-ins"), del: n(".okit-critic-del"), hl: n(".okit-critic-hl"), com: n(".okit-critic-comment"), insDeko: deko(".okit-critic-ins"), delDeko: deko(".okit-critic-del") };`);
  record("S16 Editor-Marken tragen die Kit-Klassen und die Form", ok && info.ins >= 1 && info.del >= 1 && info.hl >= 1 && info.com >= 1 && info.insDeko.includes("underline") && info.delDeko.includes("line-through"),
    `Einfügungen ${info.ins}, Löschungen ${info.del}, Hervorhebungen ${info.hl}, Kommentare ${info.com}; Einfügung „${info.insDeko}“, Löschung „${info.delDeko}“`);
}

async function s17(cdp: Cdp): Promise<void> {
  const text = fixtureText(EXAMPLE);
  await oeffne(cdp, "Lesemodus.md", text, "preview");
  const modus = await cdp.evaluate<string>(`const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit); return l && l.view && l.view.getMode ? l.view.getMode() : "";`);
  await oeffneAnsicht(cdp, "review");
  const ok = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-change")).length === 3`);
  await klickeKnopf(cdp, ".diachronic-review .okit-review-accept", 0);
  const geschrieben = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-change")).length === 2`);
  await sleep(500);
  const platte = (await datei(cdp, "Lesemodus.md")) ?? "";
  const koerperS17 = platte.slice(0, platte.indexOf("%% diachronic:begin"));
  const geaendert = koerperS17.includes("wir wollen Ihnen") && !koerperS17.includes("{~~möchten");
  record("S17 Lesemodus schreibt über vault.process", modus === "preview" && ok && geschrieben && geaendert, `Modus ${modus}, Karten gelesen ${String(ok)}, Datei auf der Platte geändert ${String(geaendert)}`);
}

async function s18(cdp: Cdp): Promise<void> {
  const text = fixtureText(TABLE);
  await oeffne(cdp, TABLE, text, "source");
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  const start = await editorText(cdp);
  await setzeEditorText(cdp, start.replace("| Haushalt | 19:15 | Anna |", "| Haushalt | 19:15 | Berta |"));
  await befehl(cdp, "diachronic:mark-changes");
  const zelleOk = await warte(cdp, `(${EDITOR}).getValue().includes("{~~Anna~>Berta~~}")`);
  const markiert = await editorText(cdp);
  const zeileEinzeilig = markiert.split("\n").some((l) => l.startsWith("| Haushalt") && l.includes("{~~Anna~>Berta~~}") && l.endsWith("|"));
  // Zeilenaufbau: eine neue Spalte lässt sich nicht als Marke schreiben.
  await setzeEditorText(cdp, markiert.replace("| Begrüßung | 19:00 | Johannes |", "| Begrüßung | 19:00 | Johannes | neu |"));
  await clearNotices(cdp);
  await befehl(cdp, "diachronic:mark-changes");
  await sleep(700);
  const meldung = await notices(cdp);
  const nach = await editorText(cdp);
  record("S18 Tabellenzelle markiert, Zeilenaufbau abgelehnt", zelleOk && zeileEinzeilig && /(table row|Tabellenzeile)/.test(meldung) && (nach.match(/\{\+\+/g) ?? []).length === 0,
    `Zelle markiert ${String(zelleOk)}, Zeile einzeilig ${String(zeileEinzeilig)}, Meldung „${meldung}“, keine Einfügungsmarke geschrieben ${String((nach.match(/\{\+\+/g) ?? []).length === 0)}`);
}

async function s19(cdp: Cdp): Promise<void> {
  const info = await cdp.evaluate<{ tab: boolean; erste: string; name: string }>(`
    const plugin = app.plugins.plugins[${q(PLUGIN_ID)}];
    const tab = app.setting && app.setting.pluginTabs ? app.setting.pluginTabs.find((t) => t.id === ${q(PLUGIN_ID)}) : null;
    const defs = tab && typeof tab.getSettingDefinitions === "function" ? tab.getSettingDefinitions() : [];
    return { tab: Boolean(tab), erste: defs[0] ? defs[0].name : "", name: plugin.settings.authorName };`);
  record("S19 Einstellungen: Hilfe-Zeile zuerst, Name gespeichert", info.tab && /^(Help|Hilfe)$/.test(info.erste) && info.name === "Johannes", `Tab registriert ${String(info.tab)}, erste Zeile „${info.erste}“, Name „${info.name}“`);
}

/** Gemeinsamer Zustand der Punkte S20–S22: eine Notiz, deren Text alles enthält, was Obsidian als Link, Tag, Aufgabe oder Kommentar liest. */
const harmlos = { name: "Stand harmlos.md", docId: "", stand: "" };
const HARMLOS_TEXT = "Siehe [[Anna]] und #wichtig\n\n- [ ] Aufgabe\n\n%% intern %%\n\n```\nCode\n```\n";

/** Was Obsidians Metadaten-Cache aus der Datei liest; `null`, bis die Datei indiziert ist. */
const CACHE = (pfad: string): string => `(() => { const f = app.vault.getAbstractFileByPath(${q(pfad)}); const c = f ? app.metadataCache.getFileCache(f) : null; return c ? { links: (c.links || []).length, tags: (c.tags || []).length, aufgaben: (c.listItems || []).filter((i) => i.task !== undefined).length, ueberschriften: (c.headings || []).length, frontmatter: Boolean(c.frontmatter) } : null; })()`;

async function s20(cdp: Cdp): Promise<void> {
  await oeffne(cdp, harmlos.name, HARMLOS_TEXT);
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  harmlos.docId = docIdAus(await editorText(cdp));
  const { dateien } = harmlos.docId ? await ersterStand(cdp, harmlos.docId) : { dateien: [] };
  harmlos.stand = dateien[0] ? `Diachronic/${harmlos.docId}/${dateien[0]}` : "";
  // Gegenprobe: derselbe Text als gewöhnliche Notiz wird gelesen. Ohne sie wäre „keine Links im Stand“ auch ein Zeichen, dass die Suche nichts findet.
  await cdp.evaluate(`await app.vault.adapter.write("Stand harmlos Kontrolle.md", ${q(HARMLOS_TEXT)}); return true;`);
  const kontrolleDa = await warte(cdp, `${CACHE("Stand harmlos Kontrolle.md")} && ${CACHE("Stand harmlos Kontrolle.md")}.links > 0`);
  const kontrolle = await cdp.evaluate<{ links: number; tags: number; aufgaben: number } | null>(`return ${CACHE("Stand harmlos Kontrolle.md")};`);
  const standDa = harmlos.stand !== "" && (await warte(cdp, `${CACHE(harmlos.stand)}`));
  const stand = standDa ? await cdp.evaluate<{ links: number; tags: number; aufgaben: number; ueberschriften: number; frontmatter: boolean } | null>(`return ${CACHE(harmlos.stand)};`) : null;
  const roh = harmlos.stand ? ((await datei(cdp, harmlos.stand)) ?? "") : "";
  record("S20 Stand-Datei ist als Markdown harmlos",
    kontrolleDa && standDa && stand !== null && stand.links === 0 && stand.tags === 0 && stand.aufgaben === 0 && stand.ueberschriften === 0 && !stand.frontmatter && !roh.startsWith("---"),
    `Kontrolle (gewöhnliche Notiz) Links ${kontrolle?.links ?? "—"}, Tags ${kontrolle?.tags ?? "—"}, Aufgaben ${kontrolle?.aufgaben ?? "—"}; Stand-Datei ${harmlos.stand || "—"}: ${stand ? `Links ${stand.links}, Tags ${stand.tags}, Aufgaben ${stand.aufgaben}, Überschriften ${stand.ueberschriften}, Frontmatter ${String(stand.frontmatter)}` : "nicht indiziert"}`);
}

async function s21(cdp: Cdp): Promise<void> {
  if (harmlos.stand === "") throw new Error("S20 hat keine Stand-Datei hinterlassen");
  const original = (await datei(cdp, harmlos.stand)) ?? "";
  // Ein schreibendes Plugin (Linter, Templater) hängt etwas an oder setzt Frontmatter davor: hier eine fremde Zeile.
  await cdp.evaluate(`await app.vault.adapter.write(${q(harmlos.stand)}, ${q(`${original}\nvon fremder Hand ergänzt\n`)}); return true;`);
  await clearNotices(cdp);
  await oeffneAnsicht(cdp, "stands");
  const ok = await warte(cdp, `document.querySelector(".diachronic-stands .diachronic-stands-hint.mod-warning")`);
  const hinweis = await cdp.evaluate<string>(`const e = document.querySelector(".diachronic-stands .diachronic-stands-hint.mod-warning"); return e ? e.textContent : "";`);
  const reihen = await cdp.evaluate<number>(`return document.querySelectorAll(".diachronic-stands .okit-vlist-row").length;`);
  const meldung = await notices(cdp);
  // Gegenprobe: die unveränderte Datei meldet nichts.
  await cdp.evaluate(`await app.vault.adapter.write(${q(harmlos.stand)}, ${q(original)}); return true;`);
  await oeffneAnsicht(cdp, "review");
  await oeffneAnsicht(cdp, "stands");
  await sleep(500);
  const still = await cdp.evaluate<boolean>(`return document.querySelector(".diachronic-stands .diachronic-stands-hint.mod-warning") === null;`);
  record("S21 Fremde Zeile in einer Stand-Datei wird gemeldet",
    ok && /(changed from outside|von außen verändert)/.test(hinweis) && reihen >= 1 && /(changed by something other|verändert)/.test(meldung) && still,
    `Hinweis „${hinweis}“, Stand bleibt in der Liste (${reihen} Zeile(n)), Meldung „${meldung}“, unveränderte Datei ohne Hinweis ${String(still)}`);
}

async function s22(cdp: Cdp): Promise<void> {
  const vorher = await editorText(cdp);
  await befehl(cdp, "diachronic:save-stand");
  const gefragt = await kommentiere(cdp, "Vor dem Umbau");
  await sleep(500);
  const dateien = await standDateien(cdp, harmlos.docId);
  const manuell = dateien.filter((f) => f.includes("-manual-"));
  const inhalt = manuell[0] ? ((await datei(cdp, `Diachronic/${harmlos.docId}/${manuell[0]}`)) ?? "") : "";
  const nach = await editorText(cdp);
  record("S22 Stand festhalten legt einen benannten Anker an",
    gefragt && manuell.length === 1 && inhalt.includes('"name":"Vor dem Umbau"') && inhalt.includes('"anchor":true') && nach === vorher && /diachronic-round: 1\n/.test(nach),
    `Name erfragt ${String(gefragt)}, manuelle Stände ${JSON.stringify(manuell)}, Name und Anker in der Datei ${String(inhalt.includes('"name":"Vor dem Umbau"') && inhalt.includes('"anchor":true'))}, Notiz und Runde unverändert ${String(nach === vorher)}`);
}

async function s23(cdp: Cdp): Promise<void> {
  // Der Stände-Ordner wird neu angelegt: nur dann fragt das Plugin, und nur, solange es noch nicht gefragt hat.
  await cdp.evaluate(`const a = app.vault.adapter; if (await a.exists("Diachronic")) await a.rmdir("Diachronic", true); const p = app.plugins.plugins[${q(PLUGIN_ID)}]; p.settings.exclusionOffered = false; await p.saveSettings(); return true;`);
  await oeffne(cdp, "Ausschluss.md", "Ein Text.\n");
  await befehl(cdp, "diachronic:hold-incoming");
  const da = await warte(cdp, `document.querySelector(".modal-container .modal-button-container")`);
  const text = await cdp.evaluate<string>(`const m = document.querySelector(".modal-container .modal"); return m ? m.textContent : "";`);
  const knoepfe = await cdp.evaluate<string[]>(`return Array.from(document.querySelectorAll(".modal-container .modal-button-container button")).map((b) => b.textContent);`);
  const bestaetigt = await bestaetige(cdp, ".modal-container .modal-button-container .mod-cta");
  const gemerkt = await cdp.evaluate<boolean>(`return app.plugins.plugins[${q(PLUGIN_ID)}].settings.exclusionOffered === true;`);
  // Die Einstellungen öffnen in der Zweitinstanz je nach Lage in einem eigenen Fenster: gefragt wird Obsidian, welcher Tab aktiv ist.
  const einstellungen = await cdp.evaluate<boolean>(`return Boolean(app.setting && app.setting.activeTab && app.setting.activeTab.id === "file");`);
  await schliesseDialog(cdp).catch(() => undefined);
  // Zweiter Stand in neuem Ordner: keine zweite Frage.
  await cdp.evaluate(`const a = app.vault.adapter; if (await a.exists("Diachronic")) await a.rmdir("Diachronic", true); return true;`);
  await oeffne(cdp, "Ausschluss.md", "Ein Text.\n");
  await befehl(cdp, "diachronic:hold-incoming").catch(() => undefined);
  await sleep(1000);
  const nochmal = await cdp.evaluate<boolean>(`return document.querySelector(".modal-container .modal-button-container") !== null;`);
  record("S23 Ausschluss wird einmal angeboten",
    da && /Diachronic/.test(text) && /(Excluded files|Ausgeschlossene Dateien)/.test(text) && bestaetigt && gemerkt && einstellungen && !nochmal,
    `Frage erschien ${String(da)}, nennt Ordner und Einstellung ${String(/Diachronic/.test(text) && /(Excluded files|Ausgeschlossene Dateien)/.test(text))}, Knöpfe ${JSON.stringify(knoepfe)}, gemerkt ${String(gemerkt)}, Einstellungen geöffnet ${String(einstellungen)}, zweite Frage ${String(nochmal)}`);
}

/** Wechselt die Ansicht der aktiven Notiz zwischen Live Preview (`source: false`) und Quelltext (`source: true`); beides ist der Bearbeitungsmodus. */
async function stelleModus(cdp: Cdp, quelltext: boolean): Promise<void> {
  await cdp.evaluate(`const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit); await l.view.setState({ ...l.view.getState(), mode: "source", source: ${String(quelltext)} }, { history: false }); return true;`);
  await sleep(500);
}

async function s24(cdp: Cdp): Promise<void> {
  const FALTE = `document.querySelector(".workspace-leaf.mod-active .cm-content .okit-critic-fold")`;
  const ZEILE = `Array.from(document.querySelectorAll(".workspace-leaf.mod-active .cm-content .cm-line")).some((l) => (l.textContent || "").includes("diachronic:begin"))`;
  await oeffne(cdp, EXAMPLE, fixtureText(EXAMPLE), "source");
  await stelleModus(cdp, false);
  const gefaltet = await warte(cdp, FALTE);
  const zeile = await cdp.evaluate<string>(`const e = ${FALTE}; return e ? e.textContent : "";`);
  const rohSichtbar = await cdp.evaluate<boolean>(`return ${ZEILE};`);
  // Quelltext-Modus: der Block ist sichtbar und editierbar, nichts gefaltet.
  await stelleModus(cdp, true);
  const ungefaltet = await warte(cdp, `!(${FALTE}) && ${ZEILE}`);
  // Zurück in Live Preview und per Klick öffnen: der Cursor kommt in den Block, die Faltung hebt sich auf.
  await stelleModus(cdp, false);
  const wieder = await warte(cdp, FALTE);
  await cdp.evaluate(`${FALTE}.click(); return true;`);
  const geoeffnet = await warte(cdp, `!(${FALTE}) && ${ZEILE}`);
  record("S24 Metadaten-Block ist im Live Preview gefaltet",
    gefaltet && /diachronic/.test(zeile) && /(entries|Einträge)/.test(zeile) && !rohSichtbar && ungefaltet && wieder && geoeffnet,
    `Live Preview: gefaltet ${String(gefaltet)}, Zeile „${zeile}“, Rohzeile sichtbar ${String(rohSichtbar)}; Quelltext: offen und ungefaltet ${String(ungefaltet)}; zurück in Live Preview gefaltet ${String(wieder)}; Klick öffnet ${String(geoeffnet)}`);
}

async function s25(cdp: Cdp): Promise<void> {
  // Ein Faden, dessen Kommentare nur im Text stehen (von Hand gesetzt, ohne Eintrag im Metadaten-Block): einer mit Namen, einer ohne.
  const text = "---\ndiachronic-id: fremderfaden\ndiachronic-round: 3\ndiachronic-status: in-review\n---\nEin {==Satz==}{>>Berta: warum<<}{>>ohne Namen<<} bleibt.\n";
  await oeffne(cdp, "Fremder Faden.md", text);
  await oeffneAnsicht(cdp, "review");
  const karte = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-comment") && !c.classList.contains("is-resolved")).length === 1`);
  const vorher = await editorText(cdp);
  const klick = await klickeKnopf(cdp, ".diachronic-review .okit-review-resolve", 0);
  const erledigt = await warte(cdp, `document.querySelector(".diachronic-review .okit-review-card.is-resolved")`);
  const nach = await editorText(cdp);
  const zeilen = nach.split("\n").filter((l) => l.startsWith('{"id"')).map((l) => JSON.parse(l) as { author: string; state: string; time: string; round: number; thread?: string });
  const koerper = (t: string): string => t.slice(0, t.indexOf("%% diachronic:begin") === -1 ? t.length : t.indexOf("%% diachronic:begin")).replace(/\n+$/, ""); // der Block hängt hinter einer Leerzeile an
  const eintraege = zeilen.length === 2 && zeilen.every((z) => z.state === "resolved" && z.round === 3 && /^20\d\d-\d\d-\d\dT/.test(z.time) && z.thread === zeilen[0]?.thread && z.thread !== undefined && !z.thread.startsWith("foreign:"));
  const autoren = zeilen.map((z) => z.author).join("|");
  // Wieder öffnen geht über den bestehenden Weg und findet den Faden an seiner neuen, festen Kennung.
  const auf = await klickeKnopf(cdp, ".diachronic-review .okit-review-reopen", 0);
  const offen = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-comment") && !c.classList.contains("is-resolved")).length === 1`);
  const wieder = await editorText(cdp);
  record("S25 Fremder Faden lässt sich erledigen und wieder öffnen",
    karte && klick && erledigt && eintraege && /^Berta\|(unknown|unbekannt)$/.test(autoren) && koerper(nach) === koerper(vorher) && auf && offen && /"state":"open"/.test(wieder) && !/"state":"resolved"/.test(wieder),
    `Karte offen ${String(karte)}, erledigt ${String(erledigt)}, Einträge ${zeilen.length} (Autoren ${autoren}, alle resolved/Runde 3/Zeit gesetzt/feste Fadenkennung ${String(eintraege)}), Körper unverändert ${String(koerper(nach) === koerper(vorher))}; wieder geöffnet ${String(offen)}`);
}

const STAENDE_PLUGINS = ".diachronic-view .diachronic-plugin-stands";
const FENSTER = ".modal-container .modal";

/** Klickt die n-te Zeile des Abschnitts und liest das geöffnete Fenster, dann „Zurück“ zur Liste. */
async function oeffneFremden(cdp: Cdp, nth: number): Promise<{ titel: string; text: string; ganz: string; knoepfe: number; knoepfeListe: number; zeilenListe: number }> {
  await klickeKnopf(cdp, `${STAENDE_PLUGINS} .okit-vlist-row`, nth);
  if (!(await warte(cdp, `document.querySelector(${q(`${FENSTER} .okit-snap-text`)})`))) throw new Error(`Zeile ${nth}: kein Stand im Fenster`);
  await sleep(400);
  const auf = await cdp.evaluate<{ titel: string; text: string; ganz: string; knoepfe: number }>(`const m = document.querySelector(${q(FENSTER)}); return { titel: m.querySelector(".modal-title").textContent, text: m.querySelector(".okit-snap-text").textContent, ganz: m.textContent, knoepfe: m.querySelectorAll(".okit-snap-action").length };`);
  await klickeKnopf(cdp, `${FENSTER} .okit-snap-back`);
  await warte(cdp, `document.querySelector(${q(`${FENSTER} .okit-vlist-row`)})`);
  const liste = await cdp.evaluate<{ knoepfeListe: number; zeilenListe: number }>(`const m = document.querySelector(${q(FENSTER)}); return { knoepfeListe: m.querySelectorAll(".okit-snap-action").length, zeilenListe: m.querySelectorAll(".okit-vlist-row").length };`);
  await schliesseDialog(cdp);
  await sleep(300);
  return { ...auf, ...liste };
}

async function s27(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  const pfad = "Lesemodus.md";
  await oeffne(cdp, pfad, fixtureText(EXAMPLE), "source");
  await oeffneAnsicht(cdp, "review");
  const karten = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-change")).length === 3`);
  await sleep(500);
  // Dieselbe Notiz in den Lesemodus, ohne dass die Seitenleiste neu zeichnet: die Karten halten den Stand von vorhin.
  await cdp.evaluate(`const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit); await l.setViewState({ ...l.getViewState(), state: { ...l.getViewState().state, mode: "preview" } }); return true;`);
  await sleep(1200);
  const modus = await cdp.evaluate<string>(`return app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.getMode();`);
  await klickeKnopf(cdp, ".diachronic-review .okit-review-accept", 0);
  const weniger = await warte(cdp, `${KARTEN}.filter((c) => c.classList.contains("is-change")).length === 2`);
  await sleep(500);
  const platte = (await datei(cdp, pfad)) ?? "";
  const geschrieben = platte.slice(0, platte.indexOf("%% diachronic:begin")).includes("wir wollen Ihnen");
  const kit = await ordnerInhalt(cdp, `.obsidian/plugins/${PLUGIN_ID}/snapshots/by-file/${pfad}`);
  const stand = kit.length === 1 && (kit[0]?.includes("{~~möchten~>wollen~~}") ?? false);
  // Den eigenen Kit-Stand zeigt der Tab „Stände“ mit dem Weg zurück.
  await oeffneAnsicht(cdp, "stands");
  const gezeigt = await warte(cdp, `document.querySelector(${q(`${STAENDE_PLUGINS} .okit-vlist-row`)})`);
  await klickeKnopf(cdp, `${STAENDE_PLUGINS} .okit-vlist-row`);
  const zurueck = await warte(cdp, `document.querySelectorAll(${q(`${FENSTER} .okit-snap-action`)}).length === 1`);
  await schliesseDialog(cdp);
  record("S27 Annehmen nach Wechsel in den Lesemodus schreibt, mit Kit-Stand davor", karten && modus === "preview" && weniger && geschrieben && stand && gezeigt && zurueck,
    `Karten ${String(karten)}, Modus ${modus}, Karte entschieden ${String(weniger)}, Datei geändert ${String(geschrieben)}, Kit-Stände ${kit.length} mit dem Text davor ${String(stand)}, im Tab gelistet ${String(gezeigt)}, Zurückholen angeboten ${String(zurueck)}`);
}

async function s28(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  const zeit = Date.UTC(2026, 9, 17, 9);
  const text = fixtureText(EXAMPLE);
  await schreibe(cdp, `.obsidian/plugins/${FREMDE[0]}/snapshots/by-file/${EXAMPLE}/${stampedName(zeit, { suffix: ".md" })}`, text.replace("Sehr geehrte Frau Berger", "Stand von svg-studio"));
  const lauf = `.obsidian/plugins/${FREMDE[1]}/undo/r1`;
  await schreibe(cdp, `${lauf}/manifest.json`, JSON.stringify({ runId: "r1", teamId: "redaktion", createdAt: zeit - 86_400_000, entries: [{ path: EXAMPLE, existedBefore: true, preHash: null, postHash: null, blob: "b1" }] }));
  await schreibe(cdp, `${lauf}/blobs/b1`, text.replace("Sehr geehrte Frau Berger", "Stand vor dem Lauf"));
  const fremd = async (): Promise<string[]> => [...(await ordnerInhalt(cdp, `.obsidian/plugins/${FREMDE[0]}`)), ...(await ordnerInhalt(cdp, `.obsidian/plugins/${FREMDE[1]}`))];
  const vorher = await fremd();
  await oeffne(cdp, EXAMPLE, text, "source");
  const notizVorher = await datei(cdp, EXAMPLE);
  await oeffneAnsicht(cdp, "stands");
  await warte(cdp, `document.querySelectorAll(${q(`${STAENDE_PLUGINS} .okit-vlist-row`)}).length === 2`);
  const abschnitt = await cdp.evaluate<{ gruppen: string[]; zeilen: number; eigene: number }>(`const s = document.querySelector(${q(STAENDE_PLUGINS)}); return { gruppen: s ? Array.from(s.querySelectorAll(".okit-vlist-group")).map((g) => g.textContent) : [], zeilen: s ? s.querySelectorAll(".okit-vlist-row").length : 0, eigene: document.querySelectorAll(".diachronic-view .diachronic-stands .okit-vlist-row").length };`);
  const eins = await oeffneFremden(cdp, 0);
  const zwei = await oeffneFremden(cdp, 1);
  const nachher = await fremd();
  const gleich = JSON.stringify(vorher) === JSON.stringify(nachher);
  const versprochen = /Restor|Zurückholen/.test(eins.ganz + zwei.ganz); // kein Text verspricht, was kein Knopf kann
  const notizGleich = (await datei(cdp, EXAMPLE)) === notizVorher;
  const eigenerOrdner = await ordnerInhalt(cdp, `.obsidian/plugins/${PLUGIN_ID}/snapshots`);
  record("S28 Stände anderer Plugins: gelistet, nur ansehbar, nichts geschrieben",
    abschnitt.zeilen === 2 && abschnitt.gruppen.join("|") === FREMDE.join("|") && eins.text.includes("Stand von svg-studio") && zwei.text.includes("Stand vor dem Lauf") && eins.knoepfe + eins.knoepfeListe + zwei.knoepfe + zwei.knoepfeListe === 0 && eins.zeilenListe === 1 && zwei.zeilenListe === 1 && vorher.length === 3 && !versprochen && gleich && notizGleich && eigenerOrdner.length === 0,
    `Zeilen ${abschnitt.zeilen} in Gruppen ${abschnitt.gruppen.join("/")} (Stände-Zeilen insgesamt ${abschnitt.eigene}), Titel „${eins.titel}“ / „${zwei.titel}“, Knöpfe zum Zurückholen ${eins.knoepfe}+${eins.knoepfeListe}+${zwei.knoepfe}+${zwei.knoepfeListe}, Text verspricht Zurückholen ${String(versprochen)}, fremde Dateien ${vorher.length} unverändert ${String(gleich)} (Inhalt und Änderungszeit), Notiz unverändert ${String(notizGleich)}, eigener Kit-Ordner leer ${String(eigenerOrdner.length === 0)}`);
}

async function s32(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, "Knoepfe.md", MARKEN, "source");
  await oeffneAnsicht(cdp, "review");
  await sleep(600);
  const namen = await cdp.evaluate<string[]>(`return [...document.querySelectorAll(".diachronic-actions button")].filter((b) => !b.hidden && b.offsetParent !== null).map((b) => b.textContent);`);
  await bild(cdp, "s32-knoepfe");
  // Seit Kit 0.164: jeder Notiz-Befehl ist aus der Seitenleiste erreichbar.
  const soll = ["Mark changes", "AI correction", "Open review page", "Send back", "Release"];
  record("S32 Die Befehle zur Notiz stehen als Knöpfe über den Karten", namen.length === 10 && soll.every((n) => namen.includes(n)), `sichtbar: ${namen.join(" | ")}`);
}

/** Ordner für die Bilder aus `--bilder`; leer = keine. */
let bilderOrdner = "";
async function bild(cdp: Cdp, name: string): Promise<void> {
  if (bilderOrdner === "") return;
  const res = (await cdp.send("Page.captureScreenshot", { format: "png" })) as unknown as { result?: { data?: string }; data?: string };
  const daten = res.result?.data ?? res.data;
  if (!daten) throw new Error("Page.captureScreenshot lieferte kein Bild");
  mkdirSync(bilderOrdner, { recursive: true });
  writeFileSync(join(bilderOrdner, `${name}.png`), Buffer.from(daten, "base64"));
}

/** Strg+Z (am Mac Cmd+Z) als echte Taste in den Editor mit Fokus. */
async function rueckgaengig(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`(${EDITOR}).focus(); return true;`);
  const taste = { key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...taste });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...taste });
  await sleep(500);
}

const MARKEN = "---\ndiachronic-id: smokeundo\ndiachronic-round: 1\ndiachronic-status: in-review\n---\nErste Zeile bleibt.\n\nZweite Zeile bleibt hier.\n\nDritte {--alte --}Zeile.\n";
const marke = async (cdp: Cdp): Promise<string> => cdp.evaluate<string>(`const ed = ${EDITOR}; const a = ed.getCursor("anchor"); const h = ed.getCursor("head"); return a.line + ":" + a.ch + "-" + h.line + ":" + h.ch;`);
const waehle = async (cdp: Cdp, wort: string): Promise<void> => {
  await cdp.evaluate(`const ed = ${EDITOR}; const i = ed.getValue().indexOf(${q(wort)}); ed.setSelection(ed.offsetToPos(i), ed.offsetToPos(i + ${wort.length})); ed.focus(); return true;`);
};

async function s29(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, "Rueckgaengig.md", MARKEN, "source");
  await sleep(1200);
  // Ein eigener Tippschritt davor: Strg+Z darf nur den Schritt danach nehmen, nicht diesen.
  await cdp.evaluate(`const ed = ${EDITOR}; ed.replaceRange("Getippt. ", ed.offsetToPos(ed.getValue().indexOf("Erste"))); ed.setCursor({ line: 7, ch: 3 }); ed.focus(); return true;`);
  await sleep(1200);
  const vorA = await editorText(cdp);
  const markeA = await marke(cdp);
  await befehl(cdp, "diachronic:accept-next");
  await warte(cdp, `!(${EDITOR}).getValue().includes("{--alte --}")`);
  const markeNachA = await marke(cdp);
  const angenommen = await editorText(cdp);
  await rueckgaengig(cdp);
  const zurueckA = await editorText(cdp);
  const markeZurueckA = await marke(cdp);
  await sleep(1200);
  await waehle(cdp, "Zweite");
  const vorK = await editorText(cdp);
  const markeK = await marke(cdp);
  await befehl(cdp, "diachronic:comment");
  await kommentiere(cdp, "Prüfen");
  await warte(cdp, `(${EDITOR}).getValue().includes("Prüfen<<}")`);
  const markeNachK = await marke(cdp);
  await bild(cdp, "s29-kommentiert");
  await rueckgaengig(cdp);
  const zurueckK = await editorText(cdp);
  const markeZurueckK = await marke(cdp);
  record("S29 Strg+Z nimmt genau das Annehmen bzw. das Kommentieren zurück, die Schreibmarke bleibt",
    angenommen !== vorA && zurueckA === vorA && markeNachA === markeA && markeZurueckA === markeA && zurueckK === vorK && vorK.includes("Getippt. ") && markeZurueckK === markeK,
    `Annehmen: Marke ${markeA} → ${markeNachA} → nach Strg+Z ${markeZurueckA}, Text wie davor ${String(zurueckA === vorA)}; Kommentar: Marke ${markeK} → ${markeNachK} → nach Strg+Z ${markeZurueckK}, Text wie davor ${String(zurueckK === vorK)}`);
}

async function s30(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  const text = MARKEN.replace("Zweite Zeile bleibt hier.", "Zweite `Zeile im Code` bleibt.");
  await oeffne(cdp, "Abgelehnt.md", text, "source");
  await waehle(cdp, "im Code");
  await clearNotices(cdp);
  await befehl(cdp, "diachronic:comment");
  await kommentiere(cdp, "Lange getippter Kommentar");
  const feld = `document.querySelector(".modal-container .okit-prompt-field")`;
  const wieder = await warte(cdp, `${feld} && ${feld}.value === "Lange getippter Kommentar"`, 5000);
  const meldung = await notices(cdp);
  await bild(cdp, "s30-abgelehnt");
  await schliesseDialog(cdp);
  await sleep(400);
  const danach = await cdp.evaluate<number>(`return document.querySelectorAll(".modal-container .okit-prompt-field").length;`);
  record("S30 Abgelehnter Kommentar: die Frage kommt mit dem getippten Text wieder",
    wieder && /code/i.test(meldung) && danach === 0 && (await editorText(cdp)) === text,
    `Frage mit Text wieder offen ${String(wieder)}, Meldung „${meldung}“, nach Abbrechen offene Fragen ${danach}, Text unverändert ${String((await editorText(cdp)) === text)}`);
}

async function s31(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, "Abgelehnt.md", MARKEN, "source");
  await clearNotices(cdp);
  await waehle(cdp, "Zweite Zeile bleibt hier.");
  await sleep(500);
  const eintraege = await rechtsklickMenue(cdp, ".workspace-leaf.mod-active .cm-content .cm-line:nth-child(" + String(await cdp.evaluate<number>(`return Array.from(document.querySelectorAll(".workspace-leaf.mod-active .cm-content > div")).findIndex((e) => e.textContent.startsWith("Zweite Zeile")) + 1;`)) + ")");
  await bild(cdp, "s31-kontextmenue");
  await schliesseMenue(cdp);
  const angebot = eintraege.some((e) => /Comment on selection|Auswahl kommentieren/i.test(e.titel));
  await schreibe(cdp, `.obsidian/plugins/${FREMDE[0]}/snapshots/by-file/${EXAMPLE}/kein-stempel.md`, "x");
  await oeffne(cdp, EXAMPLE, fixtureText(EXAMPLE), "source");
  await oeffneAnsicht(cdp, "stands");
  const hinweis = `document.querySelector(${q(`${STAENDE_PLUGINS} .diachronic-stands-hint.mod-warning`)})`;
  await warte(cdp, hinweis);
  const satz = await cdp.evaluate<string>(`const e = ${hinweis}; return e ? e.textContent : "";`);
  await bild(cdp, "s31-einzahl");
  record("S31 Kontextmenü bietet den Kommentar, ein unlesbarer Stand steht in der Einzahl", angebot && /^(1 |One |Ein )/i.test(satz),
    `Menü: ${eintraege.map((e) => e.titel).join(", ")}; Meldung „${satz}“`);
}

/** Ein eigener Brief von vorn: gehalten, überarbeitet, markiert. Esc auf die Frage darf weder Runde noch Stand hinterlassen, die Wahl PDF zählt wie die Notiz und legt ein PDF ab. */
async function s33(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, LETTER, LETTER_BODY);
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  const eingang = await editorText(cdp);
  const docId = docIdAus(eingang);
  await setzeEditorText(cdp, eingang.replace(LETTER_BODY, applyLetterEdits(LETTER_BODY)));
  await befehl(cdp, "diachronic:mark-changes");
  await warte(cdp, `(${EDITOR}).getValue().includes("%% diachronic:begin")`);
  // Das Plugin schreibt zuerst die Notiz und danach den Stand „markiert“: erst mit ihm ist der Ausgangswert für den Vergleich nach Esc vollständig.
  await warte(cdp, `(await app.vault.adapter.list(${q(`Diachronic/${docId}`)})).files.some((f) => f.includes("-marked-"))`);
  const vorher = { text: await editorText(cdp), staende: (await standDateien(cdp, docId)).length };
  await cdp.evaluate(`window.__diachronicSaved = { open: app.openWithDefaultApp, canShare: navigator.canShare }; app.openWithDefaultApp = async () => {}; navigator.canShare = () => false; return true;`);
  try {
    await befehl(cdp, "diachronic:send");
    const gefragt = await warte(cdp, `document.querySelector(${q(FORM_NOTIZ)}) && document.querySelector(${q(FORM_PDF)})`);
    await bild(cdp, "s33-frage");
    await cdp.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })); return true;`);
    const zu = await warte(cdp, `!document.querySelector(${q(FORM_NOTIZ)})`, 3000);
    await sleep(700);
    const nachEsc = { text: await editorText(cdp), staende: (await standDateien(cdp, docId)).length, export_: (await ordnerInhalt(cdp, ".diachronic-export")).length };
    const nichts = nachEsc.text === vorher.text && nachEsc.staende === vorher.staende && nachEsc.export_ === 0;

    await befehl(cdp, "diachronic:send");
    const gewaehlt = await bestaetige(cdp, FORM_PDF);
    const gezaehlt = await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-round: 2")`);
    const kopf = await pollUntil<string>(cdp, `
      const a = app.vault.adapter, d = ".diachronic-export";
      const f = (await a.exists(d)) ? (await a.list(d)).files.find((x) => x.endsWith(".pdf")) : undefined;
      if (!f) return null;
      const b = new Uint8Array(await a.readBinary(f));
      return b.length > 0 ? String.fromCharCode(...b.slice(0, 5)) + " " + b.length + " " + f : null;`, 10000, 200);
    record("S33 Zurückschicken fragt nach der Form: Esc zählt keine Runde, PDF legt eine PDF-Datei ab",
      gefragt && zu && nichts && gewaehlt && gezaehlt && (kopf ?? "").startsWith("%PDF-"),
      `Frage ${String(gefragt)}, mit Esc zu ${String(zu)}, danach Text gleich ${String(nachEsc.text === vorher.text)}, Stände ${vorher.staende} → ${nachEsc.staende}, Dateien im Export ${nachEsc.export_}; PDF gewählt ${String(gewaehlt)}, Runde 2 ${String(gezaehlt)}, Datei „${kopf ?? "keine"}“`);
  } finally {
    await schliesseDialog(cdp).catch(() => undefined);
    await cdp.evaluate(`const s = window.__diachronicSaved; if (s) { app.openWithDefaultApp = s.open; navigator.canShare = s.canShare; } delete window.__diachronicSaved; return true;`);
  }
}

async function s34(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  const text = fixtureText(EXAMPLE);
  await oeffne(cdp, EXAMPLE, text, "preview");
  const SICHT = `.workspace-leaf.mod-active .markdown-preview-view`;
  const da = await warte(cdp, `document.querySelector("${SICHT} .okit-critic-ins")`);
  const info = await cdp.evaluate<{ ins: number; del: number; hl: number; com: number; roh: string[]; insDeko: string; delDeko: string }>(`
    const c = document.querySelector("${SICHT}");
    const n = (s) => c ? c.querySelectorAll(s).length : 0;
    const deko = (s) => { const e = c && c.querySelector(s); return e ? getComputedStyle(e).textDecorationLine : ""; };
    return { ins: n(".okit-critic-ins"), del: n(".okit-critic-del"), hl: n(".okit-critic-hl"), com: n(".okit-critic-comment"), insDeko: deko(".okit-critic-ins"), delDeko: deko(".okit-critic-del"),
      roh: ((c ? c.innerText : "").match(/\\{(?:\\+\\+|--|~~|==|>>)|(?:\\+\\+|--|~~|==|<<)\\}/g) ?? []) };`);
  await bild(cdp, "s34-leseansicht");
  await sleep(500);
  const gleich = (await datei(cdp, EXAMPLE)) === text;
  record("S34 Leseansicht zeichnet die Marken ohne Begrenzer, die Datei bleibt gleich",
    da && info.ins >= 1 && info.del >= 1 && info.hl >= 1 && info.com >= 1 && info.roh.length === 0 && info.insDeko.includes("underline") && info.delDeko.includes("line-through") && gleich,
    `Einfügungen ${info.ins} („${info.insDeko}“), Löschungen ${info.del} („${info.delDeko}“), Hervorhebungen ${info.hl}, Kommentare ${info.com}, rohe Begrenzer ${JSON.stringify(info.roh)}, Datei gleich ${String(gleich)}`);
}

/** Jedes Schreiben dieser Datei schlägt fehl wie bei voller Platte; die übrigen gehen durch. `heile` stellt den Adapter wieder her. */
async function sperre(cdp: Cdp, pfad: string): Promise<void> {
  await cdp.evaluate(`
    const a = app.vault.adapter;
    window.__diachronicDisk = { write: a.write, process: a.process };
    for (const name of ["write", "process"]) a[name] = function (p, ...rest) { return p === ${q(pfad)} ? Promise.reject(new Error("ENOSPC: no space left on device")) : window.__diachronicDisk[name].call(this, p, ...rest); };
    return true;`);
}
async function heile(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`const s = window.__diachronicDisk; if (s) { app.vault.adapter.write = s.write; app.vault.adapter.process = s.process; } delete window.__diachronicDisk; return true;`);
}
const NICHT_GESICHERT = /not saved|nicht gesichert/i;
async function meldungMit(cdp: Cdp, muster: RegExp, ms = 12000): Promise<string> {
  const ende = Date.now() + ms;
  let meldung = await notices(cdp);
  while (!muster.test(meldung) && Date.now() < ende) { await sleep(200); meldung = await notices(cdp); }
  return meldung;
}

async function s35(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, "Abgelehnt.md", MARKEN, "source");
  await sleep(600);
  await clearNotices(cdp);
  let meldung = "";
  let text = "";
  let platte = "";
  try {
    await sperre(cdp, "Abgelehnt.md");
    await befehl(cdp, "diachronic:accept-next");
    meldung = await meldungMit(cdp, NICHT_GESICHERT);
    await sleep(500);
    text = await editorText(cdp);
    platte = (await datei(cdp, "Abgelehnt.md")) ?? "";
  } finally {
    await heile(cdp);
  }
  // Einzelne Entscheidungen bleiben in der offenen Notiz stehen (Kit-Prüfbaustein); die Datei behält die Marke, und die Meldung sagt, dass nichts gesichert ist.
  const angenommen = MARKEN.replace("{--alte --}", "");
  record("S35 Annehmen, das nicht gesichert wird, meldet sich mit der Notiz", NICHT_GESICHERT.test(meldung) && meldung.includes("Abgelehnt") && platte === MARKEN && text === angenommen,
    `Meldung „${meldung}“, Datei behält die Marke ${String(platte === MARKEN)}, Änderung steht noch in der offenen Notiz ${String(text === angenommen)}`);
}

async function s36(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  const zeile = "Vorlage: <% tp.date.now() %>";
  await oeffne(cdp, "Stand harmlos.md", `${zeile}\n`, "source");
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  const docId = docIdAus(await editorText(cdp));
  const { dateien } = await ersterStand(cdp, docId);
  await sleep(500);
  const roh = (await datei(cdp, `Diachronic/${docId}/${dateien[0] ?? ""}`)) ?? "";
  const notiz = (await editorText(cdp)).includes(zeile);
  record("S36 Stand-Datei zeigt keinem Vorlagen-Werkzeug eine öffnende Marke", roh !== "" && !roh.includes("<%") && roh.includes("\\u003c%") && notiz,
    `Stand-Datei ${dateien[0] ?? "keine"}, offene Marke darin ${String(roh.includes("<%"))}, maskiert ${String(roh.includes("\\u003c%"))}, Notiz unverändert ${String(notiz)}`);
}

async function s37(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, LETTER, LETTER_BODY);
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  await sleep(600);
  const vorher = await editorText(cdp);
  const stelle = "Sehr geehrte Frau Berger,";
  const antwort = await cdp.evaluate<{ ok: boolean; message?: string }>(`const r = await app.plugins.plugins[${q(PLUGIN_ID)}].api.executeTool("diachronic_propose_revision",
    { path: ${q(LETTER)}, section: ${q(stelle)}, revised: ${q(`${stelle} \`= this.file.name\``)} }, { lang: "en", confirm: async () => true }); return { ok: r.ok, message: r.message };`);
  await sleep(500);
  const gleich = (await editorText(cdp)) === vorher;
  record("S37 Kodas Vorschlag mit einer Abfrage wird abgelehnt", vorher.includes(stelle) && !antwort.ok && /commands or queries|Befehle oder Abfragen/.test(antwort.message ?? "") && gleich,
    `Antwort ok ${String(antwort.ok)}, „${antwort.message ?? ""}“, Notiz unverändert ${String(gleich)}`);
}

async function s38(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, LETTER, LETTER_BODY);
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  const eingang = await editorText(cdp);
  await setzeEditorText(cdp, eingang.replace(LETTER_BODY, applyLetterEdits(LETTER_BODY)));
  await befehl(cdp, "diachronic:mark-changes");
  await warte(cdp, `(${EDITOR}).getValue().includes("%% diachronic:begin")`);
  await cdp.evaluate(`window.__diachronicSaved = { open: app.openWithDefaultApp, canShare: navigator.canShare }; app.openWithDefaultApp = async () => {}; navigator.canShare = () => false; return true;`);
  let angeboten = false;
  let meldung = "";
  let kopieDa = false;
  let gesendet = "";
  let danach = "";
  try {
    await befehl(cdp, "diachronic:send");
    if (!(await bestaetige(cdp, FORM_NOTIZ))) throw new Error("Die Frage nach der Form (Notiz oder PDF) kam nicht");
    await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-round: 2")`);
    await sleep(800);
    gesendet = await editorText(cdp);
    const zurueck = gesendet.replace("diachronic-round: 2", "diachronic-round: 3").replace("Sehr geehrte Frau Berger,", "Sehr geehrte Frau Berger,{>>Anna: bitte auch Herrn Müller einladen<<}");
    await clearNotices(cdp);
    await cdp.evaluate(`await app.vault.create(${q(LETTER_COPY)}, ${q(zurueck)}); return true;`);
    angeboten = await warte(cdp, `document.querySelector(".notice .okit-notice button")`, 10000);
    await sperre(cdp, LETTER);
    if (angeboten) {
      await cdp.evaluate(`document.querySelector(".notice .okit-notice button").click(); return true;`);
      await bestaetige(cdp);
      meldung = await meldungMit(cdp, NICHT_GESICHERT);
      await sleep(800);
    }
    kopieDa = await cdp.evaluate<boolean>(`return app.vault.getAbstractFileByPath(${q(LETTER_COPY)}) !== null;`);
    danach = await editorText(cdp);
  } finally {
    await heile(cdp);
    await cdp.evaluate(`const s = window.__diachronicSaved; if (s) { app.openWithDefaultApp = s.open; navigator.canShare = s.canShare; } delete window.__diachronicSaved; return true;`);
  }
  record("S38 Übernahme, die nicht gesichert wird, behält die zurückgekommene Datei", angeboten && NICHT_GESICHERT.test(meldung) && kopieDa && danach === gesendet,
    `Angebot ${String(angeboten)}, Meldung „${meldung}“, Datei noch da ${String(kopieDa)}, Notiz wie gesendet ${String(danach === gesendet)}`);
}

/** Die Gegenseite schreibt Name und Fassung; beide kommen beim Übernehmen in die Eigenschaften der Notiz. */
async function s39(cdp: Cdp): Promise<void> {
  await setzeZurueck(cdp);
  await oeffne(cdp, LETTER, LETTER_BODY);
  await befehl(cdp, "diachronic:hold-incoming");
  await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-id:")`);
  await sleep(800);
  const fassung = "`$= 1+1`";
  const name = "Anna <% 1+1 %>";
  const zurueck = (await editorText(cdp))
    .replace("diachronic-round: 1", () => `diachronic-version: ${JSON.stringify(fassung)}\ndiachronic-round: 2`)
    .replace(/diachronic-participants:.*\n(?:\s+- .*\n)*/, () => `diachronic-participants: [${JSON.stringify(name)}]\n`)
    .replace("Sehr geehrte Frau Berger,", "Sehr geehrte Frau Berger,{>>Anna: bitte auch Herrn Müller einladen<<}");
  await clearNotices(cdp);
  await cdp.evaluate(`window.__diachronicSaved = { open: app.openWithDefaultApp, canShare: navigator.canShare }; app.openWithDefaultApp = async () => {}; navigator.canShare = () => false; await app.vault.create(${q(LETTER_COPY)}, ${q(zurueck)}); return true;`);
  let uebernommen = false;
  let kopf = "";
  let zurueckgeschickt = "";
  try {
    if (await warte(cdp, `document.querySelector(".notice .okit-notice button")`, 10000)) {
      await cdp.evaluate(`document.querySelector(".notice .okit-notice button").click(); return true;`);
      await bestaetige(cdp);
      uebernommen = await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-round: 2")`);
      await sleep(1500);
      kopf = /^---\n([\s\S]*?)\n---/.exec((await datei(cdp, LETTER)) ?? "")?.[1] ?? "";
      await befehl(cdp, "diachronic:send");
      if (await bestaetige(cdp, FORM_NOTIZ)) {
        await warte(cdp, `(${EDITOR}).getValue().includes("diachronic-round: 3")`);
        await sleep(800);
        zurueckgeschickt = (await datei(cdp, `.diachronic-export/${LETTER}`)) ?? "";
      }
    }
  } finally {
    await cdp.evaluate(`const s = window.__diachronicSaved; if (s) { app.openWithDefaultApp = s.open; navigator.canShare = s.canShare; } delete window.__diachronicSaved; return true;`);
  }
  const da = kopf.replace(/\u2060/g, "");
  const angekommen = da.includes("$= 1+1") && da.includes("% 1+1 %");
  const offen = kopf.includes("<%") || kopf.includes("`$=");
  const wortlaut = zurueckgeschickt.includes(fassung) && zurueckgeschickt.includes(name);
  record("S39 Name und Fassung aus der zurückgekommenen Datei bleiben in der Notiz Text", uebernommen && angekommen && !offen && wortlaut,
    `übernommen ${String(uebernommen)}, Angaben in den Eigenschaften ${String(angekommen)}, offene Marke darin ${String(offen)}, zurückgeschickt im Wortlaut ${String(wortlaut)}`);
}

// ───────────────────────── main ─────────────────────────

function setupVault(vaultName: string): void {
  baueStagingVault(vaultName);
  console.log("\nDen Vault in der Zweitinstanz registrieren (Rezept im Dateikopf) und dann:\n  npm run smoke:gui -- --port 9371");
}

/** `--only S34,S12`: nur die Gruppen mit diesen Punkten, für eine Gegenprobe an einem alten Build. Die übrigen stehen in der Bilanz als nicht gemessen. */
let nur: ReadonlySet<string> | null = null;

/** Eine Gruppe von Prüfpunkten: wirft sie, werden ihre noch fehlenden Punkte als „nichts gemessen“ geführt, und der Lauf geht weiter. */
async function gruppe(namen: ReadonlyArray<(typeof PUNKTE)[number]>, fn: () => Promise<void>): Promise<void> {
  if (nur !== null && !namen.some((n) => nur?.has(n.split(" ")[0] ?? ""))) return;
  try { await fn(); } catch (e) {
    const msg = (e as Error).message;
    console.log(`  ! Gruppe ${namen.map((n) => n.split(" ")[0]).join("/")} abgebrochen: ${msg}`);
    for (const n of namen) unmeasured(n, `Gruppe abgebrochen: ${msg}`);
  }
}

function portAus(args: ReturnType<typeof parseArgs>): number {
  const raw = args.value("port");
  const n = Number(raw);
  if (raw === undefined || !Number.isInteger(n) || n < 1024 || n > 65535) throw new Error(`--port <Zahl> fehlt oder ist ungültig (${JSON.stringify(raw)}). Den Port der eigenen Zweitinstanz angeben (Rezept im Dateikopf).`);
  return n;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  // `--vault <name>`: ein eigener Staging-Vault neben dem Standard (parallele Sessions teilen sich nichts); Setup und Lauf nehmen denselben Namen.
  const vaultFilter = args.value("vault") ?? REPO_NAME;
  if (args.has("setup")) { setupVault(vaultFilter); return; }
  const port = portAus(args);
  bilderOrdner = args.value("bilder") ?? "";
  const only = args.value("only");
  nur = only === undefined ? null : new Set(only.split(","));
  const fehler: string[] = [];
  const warnungen: string[] = [];
  let cdp: Cdp | null = null;
  let zustand: ReturnType<typeof beimAbbruch> | null = null;
  try {
    cdp = await attachTo("workspace", port, vaultFilter);
    if (!cdp) throw new Error(`Kein Obsidian-Fenster für Vault "${vaultFilter}" auf Port ${port}.`);
    const c = cdp;
    await c.mitschnitt((z) => { if (/EXCEPTION/.test(z)) warnungen.push(`Renderer: ${z}`); });
    await requireVisible(c);
    const v = await c.evaluate<{ name: string; basePath: string; configDir: string }>(`return { name: app.vault.getName(), basePath: app.vault.adapter.basePath, configDir: app.vault.configDir };`);
    console.log(`Vault: ${v.name} (${v.basePath})`);
    const herkunft = requireEigenerBuild(join(v.basePath, v.configDir, "plugins", PLUGIN_ID, "main.js"), join(REPO_ROOT, "main.js"), (m) => warnungen.push(m));
    if (herkunft.art === "ungeklaert") throw new Error("Herkunft des Builds im Vault ungeklärt — ein Lauf gegen unbelegten Stand misst möglicherweise fremden Code.");
    const instanz = await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: vaultFilter, sprache: "en" });
    const geladen = (await c.evaluate<{ g: boolean }>(`return { g: Boolean(app.plugins.plugins[${q(PLUGIN_ID)}]) };`)).g;
    if (!geladen) throw new Error(`Plugin ${PLUGIN_ID} lädt nicht (Vault ${v.name}) — ${instanz.hinweis}. Ohne es ist jeder Punkt gegenstandslos.`);
    console.log(`Plugin geladen — ${instanz.hinweis}`);
    zustand = beimAbbruch(() => setzeZurueck(c), "Fixture-Notizen, Stände und Einstellungen zurück");
    await setzeZurueck(c);

    await gruppe(["S1 Befehle registriert"], () => s1(c));
    await gruppe(["S2 Eingang festhalten: Felder und Stand-Datei", "S3 Änderungen markieren: drei Marken, Block, Rundlauf", "S26 Jeder Stand hat eine Commit-Notiz mit Eigenschaften und aufgelöstem Link"], async () => { await s2(c); await s3(c); await s26(c); });
    await gruppe(["S4 Prüfliste zeigt drei Karten", "S5 Annehmen schreibt und baut neu", "S6 Ablehnen ohne Doppel-Leerzeichen", "S7 Kommentar an Änderung und Antwort im Faden", "S8 Erledigt klappt ein, Text bleibt"], async () => {
      await s4(c); await s5(c); await s6(c); await s7(c); await s8(c);
    });
    await gruppe(["S9 Stände-Tab listet Stände nach Runde", "S10 Diff-Modal zeigt Löschung und Einfügung", "S11 Wiederherstellen legt vorher einen Stand an", "S12 Zurückschicken zählt die Runde hoch", "S13 Rücklauf bietet die Übernahme an und übernimmt"], async () => {
      await s9(c); await s10(c); await s11(c); await s12(c); await s13(c);
    });
    await gruppe(["S14 Freigeben verweigert bei offenen Änderungen"], () => s14(c));
    await gruppe(["S15 Freigeben schreibt v1 und entfernt Kommentare"], () => s15(c));
    await gruppe(["S16 Editor-Marken tragen die Kit-Klassen und die Form"], () => s16(c));
    await gruppe(["S17 Lesemodus schreibt über vault.process"], () => s17(c));
    await gruppe(["S18 Tabellenzelle markiert, Zeilenaufbau abgelehnt"], () => s18(c));
    await gruppe(["S19 Einstellungen: Hilfe-Zeile zuerst, Name gespeichert"], () => s19(c));
    await gruppe(["S20 Stand-Datei ist als Markdown harmlos", "S21 Fremde Zeile in einer Stand-Datei wird gemeldet", "S22 Stand festhalten legt einen benannten Anker an"], async () => { await s20(c); await s21(c); await s22(c); });
    await gruppe(["S23 Ausschluss wird einmal angeboten"], () => s23(c));
    await gruppe(["S24 Metadaten-Block ist im Live Preview gefaltet"], () => s24(c));
    await gruppe(["S25 Fremder Faden lässt sich erledigen und wieder öffnen"], () => s25(c));
    await gruppe(["S27 Annehmen nach Wechsel in den Lesemodus schreibt, mit Kit-Stand davor"], () => s27(c));
    await gruppe(["S28 Stände anderer Plugins: gelistet, nur ansehbar, nichts geschrieben"], () => s28(c));
    await gruppe(["S29 Strg+Z nimmt genau das Annehmen bzw. das Kommentieren zurück, die Schreibmarke bleibt"], () => s29(c));
    await gruppe(["S30 Abgelehnter Kommentar: die Frage kommt mit dem getippten Text wieder"], () => s30(c));
    await gruppe(["S31 Kontextmenü bietet den Kommentar, ein unlesbarer Stand steht in der Einzahl"], () => s31(c));
    await gruppe(["S32 Die Befehle zur Notiz stehen als Knöpfe über den Karten"], () => s32(c));
    await gruppe(["S33 Zurückschicken fragt nach der Form: Esc zählt keine Runde, PDF legt eine PDF-Datei ab"], () => s33(c));
    await gruppe(["S34 Leseansicht zeichnet die Marken ohne Begrenzer, die Datei bleibt gleich"], () => s34(c));
    await gruppe(["S35 Annehmen, das nicht gesichert wird, meldet sich mit der Notiz"], () => s35(c));
    await gruppe(["S36 Stand-Datei zeigt keinem Vorlagen-Werkzeug eine öffnende Marke"], () => s36(c));
    await gruppe(["S37 Kodas Vorschlag mit einer Abfrage wird abgelehnt"], () => s37(c));
    await gruppe(["S38 Übernahme, die nicht gesichert wird, behält die zurückgekommene Datei"], () => s38(c));
    await gruppe(["S39 Name und Fassung aus der zurückgekommenen Datei bleiben in der Notiz Text"], () => s39(c));
  } catch (e) {
    fehler.push((e as Error).message);
    console.error(`\nABBRUCH: ${(e as Error).message}`);
  } finally {
    await zustand?.schliesse();
    if (istAbgebrochen()) return; // nach Ctrl-C druckt und beendet das Abbruch-Modul
    if (cdp) {
      const n = await closeExtraLeaves(cdp).catch(() => 0);
      console.log(`\nAufgeräumt: ${n} Leaves offen. Notices: ${await notices(cdp).catch(() => "?")}`);
      cdp.close();
    }
    abschluss();
    for (const w of warnungen) console.log(`WARNUNG: ${w}`);
    if (fehler.length) process.exitCode = 2;
  }
}

runDriver(main);
