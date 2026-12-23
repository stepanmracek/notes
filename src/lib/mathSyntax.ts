// Markdown parser extension for TeX math:
//   inline   $a^2 + b^2$   (no space just inside the dollars, the closing `$`
//                           not followed by a digit, and math starting with a
//                           digit has no spaces, so "$5 and $10" stays text)
//   display  $$ … $$       (on one line, or opening and closing lines around it)
// `\$` stays a literal dollar sign, and dollars inside code are not math.

import type { BlockContext, Line, MarkdownConfig } from "@lezer/markdown";
import { tags } from "@lezer/highlight";

const DOLLAR = 36;
const BACKSLASH = 92;

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isDigit = (c: number) => c >= 48 && c <= 57;

function startsBlock(line: Line) {
  return line.next === DOLLAR && line.text.charCodeAt(line.pos + 1) === DOLLAR;
}

export const mathSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "InlineMath", style: tags.special(tags.content) },
    { name: "InlineMathMark", style: tags.processingInstruction },
    { name: "BlockMath", block: true, style: tags.special(tags.content) },
    { name: "BlockMathMark", style: tags.processingInstruction },
  ],

  parseInline: [
    {
      name: "InlineMath",
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1;
        const first = cx.char(pos + 1);
        if (first === DOLLAR || first === -1 || isSpace(first)) return -1;
        // Money, not math: "$5 and $10". Math may start with a digit ($2x$)
        // only if it has no spaces.
        const digitStart = isDigit(first);
        for (let i = pos + 1; i < cx.end; i++) {
          const c = cx.char(i);
          if (c === BACKSLASH) {
            i++; // skip the escaped character (e.g. \$)
            continue;
          }
          if (digitStart && isSpace(c)) return -1;
          if (c !== DOLLAR) continue;
          // the next unescaped $ must close it, or this $ isn't math
          if (isSpace(cx.char(i - 1)) || isDigit(cx.char(i + 1))) return -1;
          return cx.addElement(
            cx.elt("InlineMath", pos, i + 1, [cx.elt("InlineMathMark", pos, pos + 1), cx.elt("InlineMathMark", i, i + 1)]),
          );
        }
        return -1;
      },
      before: "Escape",
    },
  ],

  parseBlock: [
    {
      name: "BlockMath",
      parse(cx: BlockContext, line: Line) {
        if (!startsBlock(line)) return false;
        const start = cx.lineStart + line.pos;
        const marks = [cx.elt("BlockMathMark", start, start + 2)];
        const rest = line.text.slice(line.pos + 2).trimEnd();
        let end: number;
        if (rest.length >= 2 && rest.endsWith("$$")) {
          // $$ … $$ on a single line
          end = start + 2 + rest.length;
          marks.push(cx.elt("BlockMathMark", end - 2, end));
          cx.nextLine();
        } else {
          end = cx.lineStart + line.text.length;
          // an unclosed block runs to the end of the document, like a code fence
          while (cx.nextLine()) {
            const text = line.text.trimEnd();
            if (text.endsWith("$$")) {
              end = cx.lineStart + text.length;
              marks.push(cx.elt("BlockMathMark", end - 2, end));
              cx.nextLine();
              break;
            }
            end = cx.lineStart + line.text.length;
          }
        }
        cx.addElement(cx.elt("BlockMath", start, end, marks));
        return true;
      },
      // $$ may start right after a paragraph line, without a blank line between
      endLeaf: (_cx, line) => startsBlock(line),
      before: "FencedCode",
    },
  ],
};
