// vendored from obsidian-kit@0.171.0, src/apps/diachronic/styles.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die eigenen Regeln von Diachronic (Leerzustand, Stände-Leiste, Karten-Fokus, Diff-Fenster, Prüf-Varianten B und C; Welle 42, gehoben aus diachronic@0.4.0 `styles.css`; nur Theme-Variablen, UI-STANDARD §3). Das Kit injiziert kein CSS:
 *  das Plugin erzeugt seine `styles.css` aus dieser Konstante und den `*_CSS`-Konstanten der vendorten Bausteine. Reines Literal. */
export const DIACHRONIC_CSS = `/* Diachronic — Leerzustand, Stände-Leiste, Karten-Fokus und Diff-Fenster. */
.diachronic-empty { display: flex; flex-direction: column; align-items: center; gap: var(--size-4-3); padding: var(--size-4-6) var(--size-4-4); color: var(--text-muted); text-align: center; }
.diachronic-stands-hint { color: var(--text-muted); font-size: var(--font-ui-small); padding: var(--size-4-2) 0; }
.diachronic-stands-hint.mod-warning { color: var(--text-warning); }
.diachronic-actions { display: flex; flex-wrap: wrap; gap: var(--size-4-2); padding: var(--size-4-2) 0; }
.diachronic-actions[hidden], .diachronic-actions button[hidden] { display: none; }
.diachronic-stands-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); padding: var(--size-4-3) 0; }
.diachronic-stands-selected { width: 100%; color: var(--text-muted); font-size: var(--font-ui-small); }
.diachronic-plugin-stands { border-top: var(--border-width) solid var(--background-modifier-border); margin-top: var(--size-4-4); padding-top: var(--size-4-2); }
.diachronic-review .okit-review-card.is-focused { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.modal.diachronic-diff { width: min(92vw, 760px); }
.diachronic-diff .diachronic-diff-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: var(--line-height-normal); }
.diachronic-diff .diachronic-diff-note { color: var(--text-muted); font-size: var(--font-ui-small); margin-bottom: var(--size-4-2); }
.diachronic-inline { display: inline-flex; gap: var(--size-2-1); margin: 0 var(--size-2-1); vertical-align: baseline; white-space: nowrap; }
.diachronic-inline button { padding: 0 var(--size-4-2); height: auto; min-height: var(--size-4-5); line-height: var(--line-height-tight); font-size: var(--font-ui-smaller); }
.modal.diachronic-page { width: min(95vw, 980px); }
.diachronic-page-count { color: var(--text-muted); font-size: var(--font-ui-small); margin-bottom: var(--size-4-3); }
.diachronic-page-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 14rem); gap: var(--size-4-4); min-height: 1lh; line-height: var(--line-height-normal); }
.diachronic-page-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.diachronic-page-run { display: inline; }
.diachronic-page-highlight { background-color: var(--text-highlight-bg); }
.diachronic-page-note { border-left: 2px solid var(--interactive-accent); padding-left: var(--size-4-2); margin-bottom: var(--size-4-2); color: var(--text-muted); font-size: var(--font-ui-small); overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .modal.diachronic-diff, .modal.diachronic-page { width: 100vw; max-width: 100vw; }
  .diachronic-page-row { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
`;
