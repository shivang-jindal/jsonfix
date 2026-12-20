export type DiffKind = "same" | "del" | "add";

export interface DiffLine {
  kind: DiffKind;
  text: string;
}

/** Above this many DP cells the middle section degrades to delete-then-add. */
const MAX_CELLS = 1_000_000;

/**
 * Line diff: common prefix and suffix are trimmed first, then the middle is
 * solved with an LCS table. Repairs are minimal edits, so the middle is tiny in
 * practice; the cell cap keeps a pathological input from eating memory.
 */
export function diffLines(before: string[], after: string[]): DiffLine[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;

  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }

  const lines: DiffLine[] = before.slice(0, start).map((text) => ({ kind: "same", text }));
  const middleBefore = before.slice(start, endBefore);
  const middleAfter = after.slice(start, endAfter);

  if (middleBefore.length * middleAfter.length > MAX_CELLS) {
    for (const text of middleBefore) lines.push({ kind: "del", text });
    for (const text of middleAfter) lines.push({ kind: "add", text });
  } else {
    lines.push(...lcsDiff(middleBefore, middleAfter));
  }

  for (const text of before.slice(endBefore)) lines.push({ kind: "same", text });
  return lines;
}

function lcsDiff(before: string[], after: string[]): DiffLine[] {
  const n = before.length;
  const m = after.length;
  // lengths[i][j] = LCS length of before[i..] and after[j..]
  const lengths: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i][j] = before[i] === after[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      lines.push({ kind: "same", text: before[i] });
      i++;
      j++;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      lines.push({ kind: "del", text: before[i] });
      i++;
    } else {
      lines.push({ kind: "add", text: after[j] });
      j++;
    }
  }
  while (i < n) lines.push({ kind: "del", text: before[i++] });
  while (j < m) lines.push({ kind: "add", text: after[j++] });
  return lines;
}

function range(start: number, count: number): string {
  return count === 1 ? `${start}` : `${start},${count}`;
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Unified diff with 3 lines of context. Returns "" when the texts are equal.
 * Line endings are normalized for display; the JSON itself is never touched.
 */
export function unifiedDiff(beforeText: string, afterText: string, beforeLabel = "original", afterLabel = "repaired", context = 3): string {
  const lines = diffLines(splitLines(beforeText), splitLines(afterText));
  const changed = lines.flatMap((line, index) => (line.kind === "same" ? [] : [index]));
  if (changed.length === 0) return "";

  // Merge changes whose context windows touch or overlap.
  const ranges: Array<[number, number]> = [];
  for (const index of changed) {
    const last = ranges[ranges.length - 1];
    if (last && index - last[1] <= context * 2) last[1] = index;
    else ranges.push([index, index]);
  }

  const out: string[] = [`--- ${beforeLabel}`, `+++ ${afterLabel}`];
  let beforeConsumed = 0;
  let afterConsumed = 0;
  let cursor = 0;

  const advance = (upTo: number): void => {
    while (cursor < upTo) {
      const line = lines[cursor];
      if (line.kind !== "add") beforeConsumed++;
      if (line.kind !== "del") afterConsumed++;
      cursor++;
    }
  };

  for (const [from, to] of ranges) {
    const start = Math.max(0, from - context);
    const end = Math.min(lines.length - 1, to + context);
    advance(start);

    let beforeCount = 0;
    let afterCount = 0;
    const body: string[] = [];
    for (let i = start; i <= end; i++) {
      const line = lines[i];
      if (line.kind !== "add") beforeCount++;
      if (line.kind !== "del") afterCount++;
      body.push(`${line.kind === "same" ? " " : line.kind === "del" ? "-" : "+"}${line.text}`);
    }

    // A zero-length range starts at the line before the insertion point (diff convention).
    const beforeStart = beforeCount === 0 ? beforeConsumed : beforeConsumed + 1;
    const afterStart = afterCount === 0 ? afterConsumed : afterConsumed + 1;
    out.push(`@@ -${range(beforeStart, beforeCount)} +${range(afterStart, afterCount)} @@`);
    out.push(...body);
    advance(end + 1);
  }

  return out.join("\n");
}
