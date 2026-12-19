import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HELP, parseArgs, UsageError } from "./args.ts";
import { repairJson } from "./repair.ts";

export interface MainDeps {
  readFile: (file: string) => string;
  writeFile: (file: string, content: string) => void;
  resolve: (file: string) => string;
  log: (line: string) => void;
  error: (line: string) => void;
}

function defaultDeps(): MainDeps {
  return {
    readFile: (file) => (file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8")),
    writeFile: (file, content) => writeFileSync(file, content),
    resolve: (file) => path.resolve(file),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  };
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
  } else {
    deps.log(result.output);
    if (result.changes.length === 0) deps.error("jsonfix: no changes needed");
  }
  return 0;
}
