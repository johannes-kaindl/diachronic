# AGENTS — diachronic

## Project character

Diachronic ist ein Obsidian-Plugin (ID `diachronic`, `isDesktopOnly: false`, läuft auf Mac und iPhone): Änderungen nachverfolgen für Markdown, ähnlich „Änderungen nachverfolgen“ in Word. Stände je Notiz, Änderungen als CriticMarkup-Vorschläge, Prüf-Seitenleiste mit Annehmen, Ablehnen und Kommentaren, Versionsbrowser mit Wort-Diff und Wiederherstellen, Zurückschicken und Freigeben. Spec, Pläne und Anhänge liegen im Cockpit `25_Coding/obsidian-plugins/diachronic/_SDD/` (nicht im Repo, CORE-META-14). Dach-Regeln (Kit-first, Bibliothek ab Eins, UI-STANDARD): `../../AGENTS.md`.

Zuständigkeit: Diachronic besitzt Stände, Markieren und Prüfen von Textänderungen. Es hängt von keinem fremden Plugin ab; Marken sind CriticMarkup und bleiben ohne Plugin lesbar. Stufe 2 (Koda-Werkzeuge) und Stufe 3 (Redline-PDF) kommen als spätere Minor-Versionen.

## Architecture principles

- **Der ganze Code liegt im Kit (seit Welle 42):** die App `src/apps/diachronic/` in obsidian-kit (`mountDiachronic`), mit ihren Fachtests unter `tests/apps/diachronic/`. Hier sind nur `src/main.ts` (Hülle), Manifest, die erzeugte `styles.css`, Doku, Build, Release, GUI-Smoke samt Fixture und ein Verdrahtungstest (`tests/wiring.test.ts`). Eine Fachänderung ist: Kit-Branch, Kit-Gate, Kit-Tag, Pin in `tools/kit-sync.json`, neu vendoren, `npm run styles`.
- Vendorter Code liegt unter `src/vendor/` (die App unter `src/vendor/kit-app/diachronic/`) und `tests/vendor/` (Konfiguration `tools/kit-sync.json`, Aufruf `sh tools/sync-kit.sh`, Prüfung mit `--check`); nie von Hand editiert, Pins nur in der Konfiguration. `minAppVersion` ist 1.15.1; die Einstellungsseite wird nur aus `getSettingDefinitions()` gezeichnet.
- `core/` der App ist rein: weder `obsidian` noch `@codemirror/*` (bewacht von `npm run check:pure`). Dort liegen Frontmatter-Felder, Metadaten-Block, Markieren, Austausch, Freigabe; der Prüfkern selbst ist code-kit `critic-review`, `core/review.ts` gibt ihm nur die Ablage. `obsidian/` liest und schreibt Notizen (der Quell-Editor, den die Notiz beim Zugriff zeigt, mit dem kleinsten Bereich, sonst `vault.process`; nie ein beim Zeichnen gemerkter Editor), zeigt unter den Ständen die gesicherten Kopien anderer Plugins nur lesend (`plugin-stands`), hält die Stände im eingestellten Ordner und zeigt genau eine Ansicht (Hub-Tabs „Prüfen“ und „Stände“). Die Pfade in den folgenden Punkten sind relativ zur App.
- Frontmatter-Schlüssel wörtlich: `diachronic-id`, `diachronic-version`, `diachronic-round`, `diachronic-status`, `diachronic-participants`. Geschrieben nur mit `patchFrontmatter` und nur bei bewussten Schritten, nie bei jedem Klick.
- **Dateiendung der Stände: `STAND_EXT` in `core/types.ts`, `md`** (Entscheidung Johannes 2026-10-22 nach dem iPhone-Test: nur Markdown kommt ohne den Sync-Schalter „Andere Dateitypen synchronisieren“ aufs Telefon; `.json` war auf dem Mac unsichtbar, kam aber nicht durch). Der Preis: Obsidian führt jeden Stand als Notiz. Deshalb ist die Datei (`core/stand-file.ts`) ein Hinweis plus ein eingezäunter Block `diachronic-stand` mit einer Prüfsummenzeile und dem Stand als EINER JSON-Zeile, ohne Frontmatter: Links, Tags, Aufgaben und `%%` im Zaun liest Obsidian nicht (Smoke S20 mit Gegenprobe). Weicht eine Datei von ihrer kanonischen Darstellung ab (Linter, Templater), wird der Stand trotzdem geladen und gemeldet (S21), nie still verworfen. Den Ausschluss unter „Ausgeschlossene Dateien“ kann ein Plugin nicht setzen (kein öffentlicher Schreibweg); `obsidian/exclusion.ts` fragt einmal beim ersten Anlegen des Ordners und öffnet die Einstellung (S23). vault-rag beachtet diese Liste nicht, dort muss der Ordner in „Exclude“. Die Commit-Notizen (`core/commit-note.ts`) liegen standardmäßig NEBEN dem Stände-Ordner (`Stand notes`), nicht darin: Bases zeigt Dateien unter „Ausgeschlossene Dateien“ nicht (gemessen 2026-11-15, Obsidian 1.15.1, 0 von 2; Entscheidung Johannes 2026-11-16), also bleiben sie bei einem Ausschluss des Stände-Ordners sichtbar.
- Metadaten-Block am Ende der Notiz zwischen `%% diachronic:begin` und `diachronic:end %%`, verwaltet mit `marker-zone`; je Eintrag eine JSON-Zeile, `%` wird dort als `%` geschrieben, damit kein `%%` im Block steht.

- Befehle am Obsidian-CLI (`diachronic:…`) stehen in `obsidian/cli.ts` und rufen dieselben Schritte wie Befehle und Ansichten (`commands.ts`, `stands-panel.ts`). Jeder Aufruf bekommt einen eigenen Stand-Store. Das erste Anlegen des Stände-Ordners ist am CLI abgelehnt, solange die Frage nach „Ausgeschlossene Dateien“ nicht gestellt wurde: das CLI kann sie nicht stellen und darf sie nicht verbrauchen.

## Commands

- `npm run gate` — lint, typecheck (src, test, scripts), test, check:pure, build; muss 0 Fehler und 0 Warnungen liefern. Vor jedem Commit, mit `&&` verkettet.
- `npm run styles` — erzeugt `styles.css` aus den vendorten CSS-Konstanten (nach jedem Neu-Vendoring; nie von Hand ändern).
- `npm run fixture` — erzeugt die getrackten Beispiel-Notizen und Stände unter `fixtures/vault/notes/` aus dem vendorten App-Kern (`scripts/fixture.ts`); nie von Hand ändern.
- `npm run smoke:gui -- --setup` baut den Staging-Vault, `npm run smoke:gui -- --port <n>` fährt S1–S25 gegen eine Zweitinstanz (Rezept im Kopfkommentar von `scripts/gui-smoke.ts`, Prüfpunkte und Gegenproben in `docs/SMOKE.md`). Je Messlauf ein frischer Obsidian-Prozess, Lock für den eigenen Port.
- `npm run shots -- --port <n>` — nimmt `docs/images/*.png` auf (Vertrag in `docs/images/README.md`); Instanz mit `--lang=en-US` starten, Lock `--exclusive focus`.
- `npm run deploy` — baut und kopiert nach `$OBSIDIAN_PLUGIN_DIR`.
- `npm run release` — delegiert an `../../tools/release/`; fährt der Master nach Freigabe durch Johannes.

## Conventions

- Conventional Commits (deutsch erlaubt), Commit nur mit expliziten Pfaden, Gate vor jedem Commit.
- Texte nur in `strings.ts` der App, Schlüssel immer in `en` und `de`; Kit-Bausteine bekommen ihre Texte als Parameter.
- Styles nur mit Theme-Variablen (UI-STANDARD §3); eigene Regeln stehen in `DIACHRONIC_CSS` (`styles.ts` der App), `styles.css` ist die erzeugte Fassung (Wächter `tests/wiring.test.ts`).
- Die Art einer Änderung trägt die Form (Einfügung unterstrichen, Löschung durchgestrichen), nie die Farbe allein (Rot-Grün-Schwäche des Maintainers). „Farbe je Autor“ ist ein Schalter, Default aus.
- Markdown: ein Absatz, eine Zeile.

## Gotchas

- **Stände:** Basis für „Änderungen markieren“ ist der jüngere von „Eingang der Runde“ und „markiert“ (Stand nach jedem Markieren); Wiederherstellen eines dieser Stände speichert ihn noch einmal als jüngsten seiner Art. Die Kennung eines Standes trägt Runde und Anlass (`r2-incoming-<zufall>`), die Sprache des Namens spielt keine Rolle.
- **Offener Editor gilt:** Wer eine Notiz liest, um zu entscheiden, ob sie überschrieben werden darf, liest den Editor-Text, nicht die Platte (die hinkt dem Tippen bis zu zwei Sekunden hinterher).
- **Sprache in Zweitinstanzen:** `localStorage.language` (auch über `bereiteInstanzVor(sprache: "en")`) wirkt erst nach einem Neuladen; `--lang=en-US` beim Start stellt Englisch sofort ein. Der Smoke prüft deshalb beide Sprachen.
- **Kit-Gate:** Der commit-msg-Hook der Bibliothek-Regel ist in diesem Repo installiert (`python3 ../../tools/bibliothek/installieren.py diachronic`); er fehlt in einem frischen Klon.

- `@codemirror/state` und `@codemirror/view` sind in `esbuild.config.mjs` extern (Obsidian liefert CM6 zur Laufzeit); die `package.json` pinnt sie exakt (6.5.0, 6.38.6) und `obsidian` auf 1.13.1, weil `obsidian` den State als exakte Peer-Version verlangt. Mit `obsidian: latest` (1.14.4, Peer 6.7.6) bricht `npm install` mit `ERESOLVE`. Hebung nur zusammen mit dem Kit.
- Im Lesemodus schreibt das Plugin nie über den Editor (`replaceRange` verpufft dort), sondern über `vault.process`.
- `criticEditorExtension` liegt nicht im Barrel des Kits und wird direkt aus `kit-obsidian/critic-editor` importiert.

## Context index

- Spec und Pläne: Cockpit `$CODING_COCKPIT_VAULT/25_Coding/obsidian-plugins/diachronic/_SDD/`.
- Reports der Welle 25: Cockpit `$CODING_COCKPIT_VAULT/25_Coding/obsidian-plugins/diachronic/_Log/`.

## Memory

Befunde und Entscheidungen stehen im Cockpit `25_Coding/obsidian-plugins/diachronic/`; hier nur, was für jede Session im Repo gilt.

## Abweichungen von der Leitkonvention

keine

## UI-Abweichungen

keine
