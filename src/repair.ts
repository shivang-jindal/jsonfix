import { isSignificant, lexJson } from "./lexer.ts";
import type { Token } from "./lexer.ts";

export interface Change {
  line: number;
  action: string;
}

export interface RepairResult {
  ok: boolean;
  output: string | null;
  changes: Change[];
  warnings: Change[];
  problems: Change[];
}

interface Slot {
  token: Token;
  replacement?: string;
  drop?: boolean;
}

function decodeEscapes(inner: string): string {
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i];
    if (char !== "\\") {
      out += char;
      continue;
    }
    const next = inner[i + 1];
    if (next === undefined) {
      out += "\\";
      break;
    }
    switch (next) {
      case "n": out += "\n"; break;
      case "t": out += "\t"; break;
      case "r": out += "\r"; break;
      case "b": out += "\b"; break;
      case "f": out += "\f"; break;
      case "v": out += "\v"; break;
      case "0": out += "\0"; break;
      case "'": out += "'"; break;
      case '"': out += '"'; break;
      case "\\": out += "\\"; break;
      case "/": out += "/"; break;
      case "u": {
        const hex = inner.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else {
          out += "\\u";
          i += 1;
        }
        break;
      }
      default:
        // Keep unknown escapes visible instead of guessing.
        out += "\\" + next;
    }
    i++;
  }
  return out;
}

function convertString(token: Token): string {
  const raw = token.text;
  if (token.quote === "single") return JSON.stringify(decodeEscapes(raw.slice(1, -1)));
  // Smart quotes: no escape rules, the content is literal.
  return JSON.stringify(raw.slice(1, -1));
}

function lineOfMessage(message: string): number {
  const match = /line (\d+)/.exec(message);
  return match ? Number(match[1]) : 1;
}

/** Detect duplicate object keys in the repaired token stream. */
export function findDuplicateKeys(tokens: Token[]): Change[] {
  const warnings: Change[] = [];
  const stack: Array<{ type: "object" | "array"; keys: Set<string>; expectKey: boolean }> = [];

  for (const token of tokens) {
    if (!isSignificant(token)) continue;
    const top = stack[stack.length - 1];

    if (token.text === "{") {
      stack.push({ type: "object", keys: new Set(), expectKey: true });
      continue;
    }
    if (token.text === "[") {
      stack.push({ type: "array", keys: new Set(), expectKey: false });
      continue;
    }
    if (token.text === "}" || token.text === "]") {
      stack.pop();
      continue;
    }
    if (!top || top.type !== "object") continue;
    if (token.text === ",") {
      top.expectKey = true;
      continue;
    }
    if (token.text === ":") {
      top.expectKey = false;
      continue;
    }
    if (top.expectKey && token.kind === "string") {
      if (top.keys.has(token.text)) {
        warnings.push({ line: token.line, action: `duplicate key ${token.text} - in JSON the last value wins and the earlier one is unreachable` });
      }
      top.keys.add(token.text);
    }
  }

  return warnings;
}

/**
 * Repair the JSON dialect people actually write, keeping the original layout
 * wherever possible. It never guesses: if the result would not parse, no
 * output is returned and the reason is reported.
 */
export function repairJson(input: string): RepairResult {
  const changes: Change[] = [];
  const problems: Change[] = [];

  let text = input;
  if (text.startsWith("\uFEFF")) {
    text = text.slice(1);
    changes.push({ line: 1, action: "UTF-8 BOM" });
  }

  const lexed = lexJson(text);
  for (const problem of lexed.problems) problems.push({ line: problem.line, action: problem.message });
  if (problems.length > 0) return { ok: false, output: null, changes, warnings: [], problems };

  const slots: Slot[] = lexed.tokens.map((token) => ({ token }));
  const significant = slots.filter((slot) => isSignificant(slot.token));

  for (const slot of slots) {
    if (slot.token.kind === "comment") {
      slot.drop = true;
      changes.push({ line: slot.token.line, action: `${slot.token.text.startsWith("//") ? "//" : "/* */"} comment` });
    }
  }

  for (const slot of significant) {
    const token = slot.token;
    if (token.kind !== "string" || token.quote === "double") continue;
    slot.replacement = convertString(token);
    changes.push({
      line: token.line,
      action: token.quote === "single" ? "single-quoted string" : "smart quotes",
    });
  }

  for (const slot of significant) {
    const token = slot.token;
    if (token.kind !== "literal") continue;
    if (token.text === "NaN" || token.text === "Infinity" || token.text === "-Infinity") {
      slot.replacement = "null";
      changes.push({ line: token.line, action: `${token.text}, replaced with null because JSON cannot represent it` });
    } else if (token.text === "True" || token.text === "False" || token.text === "None") {
      slot.replacement = token.text === "True" ? "true" : token.text === "False" ? "false" : "null";
      changes.push({ line: token.line, action: `Python literal ${token.text}, converted to ${slot.replacement}` });
    }
  }

  for (let index = 0; index < significant.length; index++) {
    const slot = significant[index];
    const token = slot.token;
    if (token.kind !== "identifier" && token.kind !== "number") continue;
    const next = significant[index + 1];
    if (next && next.token.text === ":") {
      slot.replacement = JSON.stringify(token.text);
      changes.push({ line: token.line, action: `unquoted key ${token.text}` });
    } else if (token.kind === "identifier") {
      problems.push({ line: token.line, action: `bare word "${token.text}" is not valid JSON and cannot be fixed safely` });
    }
  }

  for (let index = 0; index < significant.length; index++) {
    const slot = significant[index];
    if (slot.token.text !== ",") continue;
    const next = significant[index + 1];
    if (next && (next.token.text === "}" || next.token.text === "]")) {
      slot.drop = true;
      changes.push({ line: slot.token.line, action: "trailing comma" });
    }
  }

  if (problems.length > 0) return { ok: false, output: null, changes, warnings: [], problems };

  const output = slots
    .filter((slot) => !slot.drop)
    .map((slot) => slot.replacement ?? slot.token.text)
    .join("");

  const finalTokens = slots
    .filter((slot) => !slot.drop)
    .map((slot) => ({ ...slot.token, text: slot.replacement ?? slot.token.text }));
  const warnings = findDuplicateKeys(finalTokens);

  try {
    JSON.parse(output);
  } catch (error) {
    const message = (error as Error).message;
    problems.push({ line: lineOfMessage(message), action: `still invalid after the fixes above: ${message}` });
    return { ok: false, output: null, changes, warnings, problems };
  }

  changes.sort((a, b) => a.line - b.line);
  return { ok: true, output, changes, warnings, problems: [] };
}
