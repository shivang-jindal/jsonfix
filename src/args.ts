export interface Options {
  file: string | null;
  out: string | null;
  stdout: boolean;
  diff: boolean;
  strict: boolean;
  watch: boolean;
  help: boolean;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export const HELP = `jsonfix - repair broken JSON

Usage:
  jsonfix <file> [--out fixed.json | --stdout] [--diff] [--strict] [--watch]

Arguments:
  <file>        JSON file to repair (use - to read stdin)

Options:
  --out <file>  Write the repaired JSON to this file instead of stdout
  --stdout      Print the repaired JSON to stdout (the default)
  --diff        Print a unified diff (before/after) of every repair to stdout
                instead of the repaired JSON
  --strict      Only report what is wrong; never rewrite. Exits 1 when there
                is anything to report
  --watch       Keep running and re-repair the file every time it changes
                (cannot be combined with stdin; Ctrl+C to stop)
  --help, -h    Show this help

Repairs trailing commas, single quotes, unquoted keys, // and /* */ comments,
a UTF-8 BOM, smart quotes, NaN / Infinity and Python True/False/None. Every
change is reported with its line number, and the repaired text must parse as
JSON before anything is written. If it cannot be fixed safely, jsonfix says
why and writes nothing.

Exit codes: 0 repaired or already valid, 1 could not be repaired (or --strict
found problems), 2 usage or read error.`;

export function parseArgs(argv: string[]): Options {
  const options: Options = { file: null, out: null, stdout: false, diff: false, strict: false, watch: false, help: false };
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out") {
      const value = argv[++i];
      if (!value) throw new UsageError("--out needs a file path");
      options.out = value;
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
      if (!options.out) throw new UsageError("--out needs a file path");
    } else if (arg === "--stdout") {
      options.stdout = true;
    } else if (arg === "--diff") {
      options.diff = true;
    } else if (arg === "--strict") {
      options.strict = true;
    } else if (arg === "--watch") {
      options.watch = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("-") && arg !== "-") {
      throw new UsageError(`unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (options.help) return options;
  if (positional.length === 0) throw new UsageError("missing <file>");
  if (positional.length > 1) throw new UsageError(`unexpected argument: ${positional[1]}`);
  if (options.out && options.stdout) throw new UsageError("--out and --stdout cannot be combined");
  if (options.diff && options.strict) throw new UsageError("--diff and --strict cannot be combined (--strict never rewrites)");
  options.file = positional[0];
  return options;
}
