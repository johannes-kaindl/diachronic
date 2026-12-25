// vendored from code-kit@0.148.1, src/ts/pure/fetch-fragment.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Coarse refusal for text of a model that is about to be written into a note: when it holds a fragment that can turn into a request on rendering (an image, an embed, a
 *  link target, an address, a tag that loads), the text is to be refused.
 *
 *  Counterpart of `neutralizeModelMarkdown` (that one defuses, this one refuses). A remote image in a suggested or commented text is a way out for data under prompt injection.
 *
 *  Origin: diachronic's tools for Koda (Welle 48), via obsidian-kit `src/pure/fetch-fragment.ts` (Welle 50). Pure, linear. */

/** An image or an embed (`![`), the target of a link or image (`](`), a reference definition (`]:`), every address (`//`, also without slashes `http:`, `https:`, and `\\`),
 *  `data:`, the tags and attributes that load, and `<` in front of a letter, `/` or `!`. Fixed strings after folding case, none of them holds white space, so a line break
 *  hides nothing: a pattern over Markdown never gets tight, so the check errs towards refusing. */
const FETCH_FRAGMENTS: readonly string[] = ["![", "](", "]:", "//", "http:", "https:", "\\", "data:", "<img", "<iframe", "<object", "<embed", "<svg", "src=", "srcset=", "url("];

/** Whether `text` holds such a fragment. `false` is no proof that a renderer loads nothing. */
export function hasFetchFragment(text: string): boolean {
  const t = text.toLowerCase();
  return FETCH_FRAGMENTS.some((f) => t.includes(f)) || /<[a-z/!]/.test(t);
}
