import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { main } from "../src/main.ts";
import type { MainDeps } from "../src/main.ts";

const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

function harness(overrides: Partial<MainDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: Partial<MainDeps> = { log: (line) => out.push(line), error: (line) => err.push(line), ...overrides };
  return { deps, out: () => out.join("\n"), err: () => err.join("\n") };
}

describe("main", () => {
  it("prints repaired JSON to stdout and reports changes to stderr", () => {
    const h = harness();
    assert.equal(main([fixture("broken.json")], h.deps), 0);
    const fixed = JSON.parse(h.out());
    assert.deepEqual(fixed, {
      name: "demo",
      port: 3000,
      tags: ["a", "b"],
      ratio: null,
      smart: "quoted",
      enabled: true,
    });
    assert.match(h.err(), /line \d+: fixed single-quoted string/);
    assert.match(h.err(), /trailing comma/);
    assert.match(h.err(), /smart quotes/);
  });

  it("reports no changes for valid JSON and prints it unchanged", () => {
    const h = harness();
    assert.equal(main([fixture("valid.json")], h.deps), 0);
    assert.equal(h.out(), readFileSync(fixture("valid.json"), "utf8"));
    assert.match(h.err(), /no changes needed/);
  });

  it("writes to --out without touching the input", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "jsonfix-"));
    const out = path.join(dir, "fixed.json");
    const before = readFileSync(fixture("broken.json"), "utf8");
    const h = harness();
    assert.equal(main([fixture("broken.json"), "--out", out], h.deps), 0);
    assert.equal(readFileSync(fixture("broken.json"), "utf8"), before);
    assert.doesNotThrow(() => JSON.parse(readFileSync(out, "utf8")));
    assert.equal(h.out(), "");
    assert.match(h.err(), /wrote/);
  });

  it("refuses to overwrite the input file", () => {
    const h = harness();
    assert.equal(main([fixture("broken.json"), "--out", fixture("broken.json")], h.deps), 2);
    assert.match(h.err(), /refusing to overwrite/);
  });

  it("supports --stdout explicitly", () => {
    const h = harness();
    assert.equal(main([fixture("valid.json"), "--stdout"], h.deps), 0);
    assert.match(h.out(), /"ok": true/);
  });

  it("--diff prints a unified diff instead of the repaired JSON", () => {
    const h = harness();
    assert.equal(main([fixture("broken.json"), "--diff"], h.deps), 0);
    const out = h.out();
    assert.match(out, /^--- broken\.json$/m);
    assert.match(out, /^\+\+\+ broken\.json \(repaired\)$/m);
    assert.match(out, /^@@ /m);
    assert.match(out, /^-\s+\/\/ app config$/m);
    assert.match(out, /^-\s+'name': 'demo',$/m);
    assert.match(out, /^\+\s+"name": "demo",$/m);
  });

  it("--diff with --out writes the file and still prints the diff", () => {
    const written: Array<[string, string]> = [];
    const h = harness({ writeFile: (file, content) => written.push([file, content]) });
    assert.equal(main([fixture("broken.json"), "--diff", "--out", "fixed.json"], h.deps), 0);
    assert.equal(written.length, 1);
    assert.match(h.out(), /^@@ /m);
  });

  it("--diff prints nothing for valid JSON", () => {
    const h = harness();
    assert.equal(main([fixture("valid.json"), "--diff"], h.deps), 0);
    assert.equal(h.out(), "");
    assert.match(h.err(), /no changes needed/);
  });

  it("--strict reports but never rewrites", () => {
    const h = harness();
    assert.equal(main([fixture("broken.json"), "--strict"], h.deps), 1);
    const report = h.out();
    assert.match(report, /line \d+: fixable: /);
    assert.match(report, /invalid JSON/);
    assert.match(h.err(), /^$/);
  });

  it("--strict exits 0 for valid JSON", () => {
    const h = harness();
    assert.equal(main([fixture("valid.json"), "--strict"], h.deps), 0);
    assert.match(h.out(), /valid JSON/);
  });

  it("--strict flags duplicate keys", () => {
    const h = harness();
    assert.equal(main([fixture("duplicate.json"), "--strict"], h.deps), 1);
    assert.match(h.out(), /duplicate key/);
  });

  it("writes nothing when the file cannot be repaired", () => {
    const h = harness();
    assert.equal(main([fixture("unfixable.json")], h.deps), 1);
    assert.equal(h.out(), "");
    assert.match(h.err(), /nothing written/);
  });

  it("exits 2 when the file cannot be read", () => {
    const h = harness();
    assert.equal(main(["does-not-exist.json"], h.deps), 2);
    assert.match(h.err(), /cannot read/);
  });

  it("exits 2 on usage errors", () => {
    const h = harness();
    assert.equal(main([], h.deps), 2);
    assert.equal(main(["a.json", "--out", "b.json", "--stdout"], h.deps), 2);
  });

  it("prints help and exits 0", () => {
    const h = harness();
    assert.equal(main(["--help"], h.deps), 0);
    assert.match(h.out(), /Usage:/);
  });

  it("reads stdin when the file is -", () => {
    const h = harness({ readFile: () => '{"a": 1,}' });
    assert.equal(main(["-"], h.deps), 0);
    assert.equal(h.out(), '{"a": 1}');
  });

  it("writes through the injected writer", () => {
    const written: Array<[string, string]> = [];
    const h = harness({ writeFile: (file, content) => written.push([file, content]) });
    assert.equal(main([fixture("valid.json"), "--out", "somewhere.json"], h.deps), 0);
    assert.equal(written.length, 1);
    assert.equal(written[0][0], "somewhere.json");
  });

  it("--watch repairs once, then again on every change", () => {
    const h = harness();
    let contents = "{name: 'demo',}";
    let onChange: (() => void) | null = null;
    const watched: string[] = [];
    const code = main(["data.json", "--watch"], {
      ...h.deps,
      readFile: () => contents,
      watch: (file, callback) => {
        watched.push(file);
        onChange = callback;
        return () => {};
      },
    });
    assert.equal(code, 0);
    assert.deepEqual(watched, ["data.json"]);
    assert.match(h.err(), /watching data\.json/);
    assert.match(h.err(), /pass 1/);
    assert.deepEqual(JSON.parse(h.out().split("\n")[0]), { name: "demo" });

    contents = '{"name": "changed"}';
    assert.ok(onChange !== null);
    (onChange as () => void)();
    assert.match(h.err(), /pass 2/);
    assert.deepEqual(JSON.parse(h.out().split("\n")[1]), { name: "changed" });
  });

  it("--watch keeps going when a pass cannot repair the file", () => {
    const h = harness();
    let contents = "{{{";
    let onChange: (() => void) | null = null;
    main(["data.json", "--watch"], {
      ...h.deps,
      readFile: () => contents,
      watch: (_file, callback) => {
        onChange = callback;
        return () => {};
      },
    });
    assert.match(h.err(), /nothing written/);

    contents = '{"ok": true}';
    (onChange as () => void)();
    assert.deepEqual(JSON.parse(h.out()), { ok: true });
  });

  it("--watch with --out rewrites the output on each pass", () => {
    const written: string[] = [];
    const h = harness();
    let contents = '{"a": 1,}';
    let onChange: (() => void) | null = null;
    main(["data.json", "--watch", "--out", "fixed.json"], {
      ...h.deps,
      readFile: () => contents,
      writeFile: (_file, content) => written.push(content),
      watch: (_file, callback) => {
        onChange = callback;
        return () => {};
      },
    });
    contents = '{"a": 2,}';
    (onChange as () => void)();
    assert.deepEqual(written.map((text) => JSON.parse(text)), [{ a: 1 }, { a: 2 }]);
  });

  it("--watch refuses stdin", () => {
    const h = harness();
    assert.equal(main(["-", "--watch"], h.deps), 2);
    assert.match(h.err(), /--watch needs a file/);
  });
});
