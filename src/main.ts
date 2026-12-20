import { readFileSync, watch, writeFileSync } from "node:fs";
import path from "node:path";
import { HELP, parseArgs, UsageError } from "./args.ts";
import type { Options } from "./args.ts";
import { repairJson } from "./repair.ts";
import { unifiedDiff } from "./diff.ts";

export interface MainDeps {
  readFile: (file: string) => string;
  writeFile: (file: string, content: string) => void;
  resolve: (file: string) => string;
  watch: (file: string, onChange: () => void) => () => void;
  log: (line: string) => void;
  error: (line: string) => void;
}

/**
 * Watch the file's directory rather than the file: editors often save by
 * replacing the file, which ends a watcher attached to the old inode.
 * Events are debounced because one save can fire several of them.
 */
function defaultWatch(file: string, onChange: () => void): () => void {
  const absolute = path.resolve(file);
  const directory = path.dirname(absolute);
  const base = path.basename(absolute);
  let timer: NodeJS.Timeout | null = null;
  const watcher = watch(directory, (_event, changed) => {
    if (changed && changed.toString() !== base) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, 60);
  });
  return () => {
    if (timer) clearTimeout(timer);
    watcher.close();
  };
}

function defaultDeps(): MainDeps {
  return {
    readFile: (file) => (file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8")),
    writeFile: (file, content) => writeFileSync(file, content),
    resolve: (file) => path.resolve(file),
    watch: defaultWatch,
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  };
}

/** One repair pass. Returns the exit code the one-shot mode would use. */
function runOnce(file: string, options: Options, deps: MainDeps): number {
  let text: string;
  try {
    text = deps.readFile(file);
  } catch (error) {
    deps.error(`jsonfix: cannot read ${file}: ${(error as Error).message}`);
    return 2;
  }

  const result = repairJson(text);

  if (options.strict) {
    const lines: string[] = [];
    for (const change of result.changes) lines.push(`line ${change.line}: fixable: ${change.action}`);
    for (const warning of result.warnings) lines.push(`line ${warning.line}: ${warning.action}`);
    for (const problem of result.problems) {
      if (problem.action.startsWith("still invalid")) continue;
      lines.push(`line ${problem.line}: ${problem.action}`);
    }
    let originalError: string | null = null;
    try {
      JSON.parse(text);
    } catch (error) {
      originalError = (error as Error).message;
    }
    if (originalError) lines.push(`invalid JSON: ${originalError}`);
    if (lines.length === 0) {
      deps.log("valid JSON, no problems found");
      return 0;
    }
    deps.log(lines.join("\n"));
    return 1;
  }

  for (const change of result.changes) deps.error(`line ${change.line}: fixed ${change.action}`);
  for (const warning of result.warnings) deps.error(`line ${warning.line}: ${warning.action}`);

  if (!result.ok || result.output === null) {
    for (const problem of result.problems) deps.error(`line ${problem.line}: ${problem.action}`);
    deps.error("jsonfix: nothing written; the input could not be repaired safely");
    return 1;
  }

  if (options.out) {
    deps.writeFile(options.out, result.output);
    const count = result.changes.length;
    deps.error(`jsonfix: wrote ${options.out}${count > 0 ? ` (${count} change${count === 1 ? "" : "s"})` : ""}`);
  }

  if (options.diff) {
    const label = file === "-" ? "stdin" : path.basename(file);
    const diffText = unifiedDiff(text, result.output, label, `${label} (repaired)`);
    if (diffText) deps.log(diffText);
  } else if (!options.out) {
    deps.log(result.output);
  }

  if (result.changes.length === 0 && !options.out) deps.error("jsonfix: no changes needed");
  return 0;
}

export function main(argv: string[], overrides: Partial<MainDeps> = {}): number {
  const deps: MainDeps = { ...defaultDeps(), ...overrides };

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      deps.error(`jsonfix: ${error.message}`);
      deps.error("Try 'jsonfix --help'.");
      return 2;
    }
    throw error;
  }

  if (options.help) {
    deps.log(HELP);
    return 0;
  }

  const file = options.file ?? "-";
  if (options.out && file !== "-" && deps.resolve(options.out) === deps.resolve(file)) {
    deps.error(`jsonfix: refusing to overwrite the input file (${file}); choose another --out or use --stdout`);
    return 2;
  }

  if (options.watch) {
    if (file === "-") {
      deps.error("jsonfix: --watch needs a file, not stdin");
      return 2;
    }
    let pass = 0;
    const tick = (): void => {
      pass += 1;
      deps.error(`jsonfix: pass ${pass} for ${file}`);
      runOnce(file, options, deps);
    };
    deps.error(`watching ${file} for changes (Ctrl+C to stop)`);
    tick();
    deps.watch(file, tick);
    return 0;
  }

  return runOnce(file, options, deps);
}
