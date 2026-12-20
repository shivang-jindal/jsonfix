# jsonfix

Repair broken JSON.

## What it solves

`JSON.parse` fails with a position and nothing else:

```
SyntaxError: Expected property name or '}' in JSON at position 4 (line 2 column 3)
```

...on a config that a human hand-edited: a trailing comma, a `// comment`, single
quotes, smart quotes from a text editor, a BOM, `NaN`, or a Python dict dumped
with `True`. `jsonfix` repairs the common damage, tells you exactly what it
changed and on which line, and refuses to write anything it could not prove is
valid JSON.

## Before / after

Before - a hand-edited config:

```json
{
  // app config
  'name': 'demo',
  "port": 3000,
  "tags": ["a", "b",],
  "ratio": NaN,
  "enabled": True,
}
```

After - `jsonfix broken.json`:

```
line 2: fixed // comment
line 3: fixed single-quoted string
line 5: fixed trailing comma
line 6: fixed NaN, replaced with null because JSON cannot represent it
line 8: fixed Python literal True, converted to true
line 8: fixed trailing comma
{
  "name": "demo",
  "port": 3000,
  "tags": ["a", "b"],
  "ratio": null,
  "enabled": true
}
```

Want to see exactly what changed, line by line, before trusting it?
`jsonfix broken.json --diff` prints a unified diff instead of the repaired
JSON.

## When to use it

- A `.json` config, `package.json`, `tsconfig.json` or fixture fails to parse
  and the error message points at a character, not a cause.
- A file went through a text editor, a chat, or a Windows clipboard and picked
  up smart quotes, a BOM or CRLF oddities.
- You pasted a JavaScript object literal or a Python dict and need real JSON.
- You want to review a repair (`--diff`) before writing it (`--out`).
- CI should fail on broken JSON without rewriting it (`--strict`).

## Install

```sh
npm install -g jsonfix
# or from the repo
node src/cli.ts broken.json
```

Requires Node 24 or newer.

## Usage

```
jsonfix <file> [--out fixed.json | --stdout] [--diff] [--strict] [--watch]
```

`<file>` can be `-` to read stdin.

| Option | Meaning |
| --- | --- |
| `--out <file>` | Write the repaired JSON there instead of stdout. Refuses to overwrite the input. |
| `--stdout` | Print to stdout (the default). |
| `--diff` | Print a unified diff of the repairs (before/after) to stdout instead of the repaired JSON. Works with `--out` and `--watch`; cannot be combined with `--strict`. |
| `--strict` | Only report what is wrong. Never rewrites. Exit 1 if there is anything to report. |
| `--watch` | Keep running and re-repair the file on every save (Ctrl+C to stop). Cannot read stdin. |
| `--help`, `-h` | Show help. |

Exit codes: `0` repaired or already valid, `1` could not be repaired (or
`--strict` found problems), `2` usage or read error.

The repaired JSON goes to stdout (or `--out`); the change report goes to
stderr, so `jsonfix x.json > clean.json` gives you clean JSON on stdout and
the report in your terminal.

### Watch mode

`jsonfix broken.json --watch` repairs once, then watches the file and repairs
it again on every save, printing each pass to stderr. A pass that cannot
repair the file reports why and keeps watching - the next save is tried
anyway. Both `--strict` (live report, no writing) and `--out` (rewrite the
output file on each pass) work with `--watch`.

## What it fixes

- trailing commas in objects and arrays
- single-quoted strings (with JS-style escapes decoded)
- unquoted object keys, including numeric ones
- `//` and `/* */` comments
- a UTF-8 BOM
- smart quotes (`"` `"` `'` `'`) used as string delimiters
- `NaN`, `Infinity`, `-Infinity` (replaced with `null`, reported loudly -
  JSON cannot represent them)
- Python literals `True` / `False` / `None`

Formatting is preserved: whitespace and line breaks are kept byte for byte,
only the broken pieces change.

## What it refuses to do

If the repaired text still does not parse as JSON, nothing is written. It
prints what it fixed and the exact parse error. It does not guess:

- no filling in missing values, brackets or commas it cannot prove
- no bare words turned into strings (`{"a": undefined}` is reported, not guessed)
- no number rewriting (`01` stays `01` and is reported as still invalid)
- no `eval`, ever - input is tokenized and re-emitted as text

Duplicate object keys are reported as warnings: JSON keeps the last value and
the earlier one becomes unreachable, which is worth knowing before you commit.

## Example

```
$ jsonfix broken.json
line 2: fixed // comment
line 3: fixed single-quoted string
line 3: fixed single-quoted string
line 5: fixed trailing comma
line 6: fixed NaN, replaced with null because JSON cannot represent it
line 7: fixed smart quotes
line 7: fixed smart quotes
line 8: fixed Python literal True, converted to true
line 8: fixed trailing comma
{
  "name": "demo",
  "port": 3000,
  "tags": ["a", "b"],
  "ratio": null,
  "smart": "quoted",
  "enabled": true
}
```

`--strict` on the same file:

```
line 2: fixable: // comment
line 3: fixable: single-quoted string
...
invalid JSON: Expected property name or '}' in JSON at position 4 (line 2 column 3)
```

## Limits (honest ones)

- It repairs the listed dialect, not arbitrary broken text. A file missing
  half its structure will be reported, not reconstructed.
- `NaN` / `Infinity` become `null`: that is a real loss of information, which
  is why every replacement is reported.
- A smart single quote used as an apostrophe inside a smart-quoted string is
  ambiguous (`'it's'`) and is reported as an unexpected character.
- Duplicate keys are warned about, not removed - removing one could delete
  data that the JSON semantics already hide.
- Unknown backslash escapes in single-quoted strings are kept visible rather
  than guessed.
- The whole file is read and validated at once; JSON validity is a
  whole-document property, so there is no streaming mode.

## Layout

```
src/
  lexer.ts   tolerant tokenizer (strings, comments, literals, line numbers)
  repair.ts  minimal-edit repair plus duplicate-key warnings
  diff.ts    unified before/after diff for --diff
  args.ts    argument parsing and --help
  main.ts    orchestration, strict mode, output handling
  cli.ts     entry point
test/        node:test suites and real fixture files
```

## Development

```sh
npm test
node src/cli.ts --help
```

## License

MIT
