export type TokenKind = "whitespace" | "comment" | "string" | "number" | "literal" | "identifier" | "punctuation";

export type Quote = "double" | "single" | "smart-double" | "smart-single";

export interface Token {
  kind: TokenKind;
  text: string;
  start: number;
  end: number;
  line: number;
  quote?: Quote;
}

export interface LexProblem {
  line: number;
  message: string;
}

export interface LexResult {
  tokens: Token[];
  problems: LexProblem[];
}

const PUNCTUATION = new Set(["{", "}", "[", "]", ":", ","]);
const LITERAL = /^(?:NaN|Infinity|true|false|null|True|False|None)\b/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$.-]*/;

export function countNewlines(text: string): number {
  let count = 0;
  for (const char of text) if (char === "\n") count++;
  return count;
}

export function isSignificant(token: Token): boolean {
  return token.kind !== "whitespace" && token.kind !== "comment";
}

/**
 * Tolerant JSON tokenizer. It accepts what people actually write: single and
 * smart quotes, comments, unquoted words, trailing garbage in values. It never
 * evaluates anything and never throws.
 */
export function lexJson(text: string): LexResult {
  const tokens: Token[] = [];
  const problems: LexProblem[] = [];
  let index = 0;
  let line = 1;

  const push = (kind: TokenKind, start: number, end: number, quote?: Quote): void => {
    const chunk = text.slice(start, end);
    tokens.push({ kind, text: chunk, start, end, line, quote });
    line += countNewlines(chunk);
  };

  while (index < text.length) {
    const char = text[index];

    if (/\s/.test(char)) {
      const start = index;
      while (index < text.length && /\s/.test(text[index])) index++;
      push("whitespace", start, index);
      continue;
    }

    if (char === "/" && text[index + 1] === "/") {
      const start = index;
      while (index < text.length && text[index] !== "\n") index++;
      push("comment", start, index);
      continue;
    }

    if (char === "/" && text[index + 1] === "*") {
      const start = index;
      const close = text.indexOf("*/", index + 2);
      if (close === -1) {
        problems.push({ line, message: "unterminated /* comment" });
        push("comment", start, text.length);
        index = text.length;
      } else {
        index = close + 2;
        push("comment", start, index);
      }
      continue;
    }

    if (char === '"' || char === "'" || char === "\u201C" || char === "\u2018") {
      const start = index;
      const quote: Quote = char === '"' ? "double" : char === "'" ? "single" : char === "\u201C" ? "smart-double" : "smart-single";
      const closer = quote === "double" ? '"' : quote === "single" ? "'" : quote === "smart-double" ? "\u201D" : "\u2019";
      const escapes = quote === "double" || quote === "single";
      index++;
      let closed = false;
      while (index < text.length) {
        const current = text[index];
        if (escapes && current === "\\") {
          index += 2;
          continue;
        }
        if (current === closer) {
          index++;
          closed = true;
          break;
        }
        if (current === "\n" && !escapes) break;
        index++;
      }
      if (!closed) {
        const label = quote === "smart-double" || quote === "smart-single" ? "smart-quoted" : `${quote}-quoted`;
        problems.push({ line, message: `unterminated ${label} string` });
      }
      push("string", start, index, quote);
      continue;
    }

    if (char === "-" && text.startsWith("Infinity", index + 1)) {
      push("literal", index, index + 9);
      index += 9;
      continue;
    }

    const literal = LITERAL.exec(text.slice(index));
    if (literal) {
      push("literal", index, index + literal[0].length);
      index += literal[0].length;
      continue;
    }

    const number = NUMBER.exec(text.slice(index));
    if (number) {
      push("number", index, index + number[0].length);
      index += number[0].length;
      continue;
    }

    const identifier = IDENTIFIER.exec(text.slice(index));
    if (identifier) {
      push("identifier", index, index + identifier[0].length);
      index += identifier[0].length;
      continue;
    }

    if (PUNCTUATION.has(char)) {
      push("punctuation", index, index + 1);
      index++;
      continue;
    }

    problems.push({ line, message: `unexpected character "${char}"` });
    index++;
  }

  return { tokens, problems };
}
