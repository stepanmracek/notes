// Full-text search over notes. One matcher serves both the result list and the
// highlighting in the editor, so they always agree.
//
// Query: words separated by spaces, all must appear (title or text, any order);
// "quoted words" must appear together. Case and accents are ignored (`cesky`
// finds `Česky`), and a word matches from the start of a word (`rent` finds
// `rental`, not `parent`).

import { nameOf } from "./api";

/** Text with case and accents folded; map[i] is where folded char i came from. */
export interface Folded {
  text: string;
  map: number[];
}

export function fold(s: string): Folded {
  let text = "";
  const map: number[] = [];
  let i = 0;
  for (const ch of s) {
    const f = ch.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    text += f;
    for (let k = 0; k < f.length; k++) map.push(i);
    i += ch.length;
  }
  map.push(s.length);
  return { text, map };
}

/** Folded search terms, or [] for an empty query. */
export function parseQuery(query: string): string[] {
  const terms: string[] = [];
  for (const m of query.matchAll(/"([^"]*)"?|(\S+)/g)) {
    const t = fold((m[1] ?? m[2]).trim().replace(/\s+/g, " ")).text;
    if (t) terms.push(t);
  }
  return terms;
}

const wordChar = /[\p{L}\p{N}]/u;

/** Occurrences of a folded term that start a word, as ranges in the original text. */
export function findTerm(f: Folded, term: string, out: Range[] = []): Range[] {
  for (let i = f.text.indexOf(term); i >= 0; i = f.text.indexOf(term, i + 1)) {
    if (i > 0 && wordChar.test(f.text[i - 1])) continue;
    out.push({ from: f.map[i], to: f.map[i + term.length] });
  }
  return out;
}

/** All matches of all terms, sorted and without overlaps. */
export function findAll(f: Folded, terms: string[]): Range[] {
  const all: Range[] = [];
  for (const t of terms) findTerm(f, t, all);
  all.sort((a, b) => a.from - b.from || b.to - a.to);
  const out: Range[] = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && r.from < last.to) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

export interface Range {
  from: number;
  to: number;
}

/** A piece of a result line; `hit` pieces are the matched text. */
export interface Segment {
  text: string;
  hit: boolean;
}

export interface Snippet {
  segments: Segment[];
  /** The first match on this line, in the note's text. */
  from: number;
  to: number;
}

export interface Result {
  id: string;
  title: Segment[];
  /** Path of the parent notes, e.g. "Trip › Packing". */
  path: string;
  count: number;
  snippets: Snippet[];
  /** Where to jump when the note itself is chosen (its first match, if any). */
  from: number;
  to: number;
}

/** A note prepared for searching (folding is the expensive part, so it's kept). */
export interface Indexed {
  id: string;
  text: string;
  body: Folded;
  name: Folded;
}

export function indexNote(id: string, text: string): Indexed {
  return { id, text, body: fold(text), name: fold(nameOf(id)) };
}

const MAX_SNIPPETS = 3;
const MAX_RESULTS = 200;
const LINE_WINDOW = 140;

function segments(text: string, ranges: Range[], offset = 0): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const r of ranges) {
    const a = r.from - offset;
    const b = r.to - offset;
    if (a > pos) out.push({ text: text.slice(pos, a), hit: false });
    out.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
  return out;
}

/** The line around a match, shortened around its first match if long. */
function snippet(text: string, lineFrom: number, lineTo: number, ranges: Range[]): Snippet {
  let from = lineFrom;
  let to = lineTo;
  // drop leading indentation
  while (from < to && /\s/.test(text[from])) from++;
  let pre = "";
  let post = "";
  if (to - from > LINE_WINDOW) {
    const start = Math.max(from, ranges[0].from - 40);
    if (start > from) {
      from = start;
      pre = "…";
    }
    if (to - from > LINE_WINDOW) {
      to = from + LINE_WINDOW;
      post = "…";
    }
  }
  const inside = ranges
    .filter((r) => r.to > from && r.from < to)
    .map((r) => ({ from: Math.max(r.from, from), to: Math.min(r.to, to) }));
  const segs = segments(text.slice(from, to), inside, from);
  if (pre) segs.unshift({ text: pre, hit: false });
  if (post) segs.push({ text: post, hit: false });
  return { segments: segs, from: ranges[0].from, to: ranges[0].to };
}

export function search(notes: Indexed[], query: string): Result[] {
  const terms = parseQuery(query);
  if (!terms.length) return [];
  const scored: { score: number; result: Result }[] = [];
  for (const n of notes) {
    let score = 0;
    let ok = true;
    for (const t of terms) {
      const inTitle = findTerm(n.name, t).length;
      const inBody = findTerm(n.body, t).length;
      if (!inTitle && !inBody) {
        ok = false;
        break;
      }
      score += inTitle * 100 + Math.min(inBody, 20);
    }
    if (!ok) continue;

    const hits = findAll(n.body, terms);
    const snippets: Snippet[] = [];
    let i = 0;
    while (i < hits.length && snippets.length < MAX_SNIPPETS) {
      const lineFrom = n.text.lastIndexOf("\n", hits[i].from - 1) + 1;
      let lineTo = n.text.indexOf("\n", hits[i].from);
      if (lineTo < 0) lineTo = n.text.length;
      const onLine: Range[] = [];
      while (i < hits.length && hits[i].from < lineTo) onLine.push(hits[i++]);
      if (/^\s{0,3}#/.test(n.text.slice(lineFrom, lineTo))) score += 10; // a heading
      snippets.push(snippet(n.text, lineFrom, lineTo, onLine));
    }
    const name = nameOf(n.id);
    scored.push({
      score,
      result: {
        id: n.id,
        title: segments(name, findAll(n.name, terms)),
        path: n.id.split("/").slice(0, -1).join(" › "),
        count: hits.length,
        snippets,
        from: hits[0]?.from ?? 0,
        to: hits[0]?.to ?? 0,
      },
    });
  }
  scored.sort((a, b) => b.score - a.score || a.result.id.localeCompare(b.result.id));
  return scored.slice(0, MAX_RESULTS).map((s) => s.result);
}
