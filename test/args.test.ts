import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs, UsageError } from "../src/args.ts";

describe("parseArgs", () => {
  it("takes one file", () => {
    assert.equal(parseArgs(["broken.json"]).file, "broken.json");
  });

  it("accepts - for stdin", () => {
    assert.equal(parseArgs(["-"]).file, "-");
  });

  it("takes --out with a value", () => {
    assert.equal(parseArgs(["a.json", "--out", "fixed.json"]).out, "fixed.json");
  });

  it("takes --out=value", () => {
    assert.equal(parseArgs(["a.json", "--out=fixed.json"]).out, "fixed.json");
  });

  it("takes --stdout and --strict", () => {
    const options = parseArgs(["a.json", "--stdout", "--strict"]);
    assert.equal(options.stdout, true);
    assert.equal(options.strict, true);
  });

  it("takes --watch", () => {
    assert.equal(parseArgs(["a.json", "--watch"]).watch, true);
    assert.equal(parseArgs(["a.json"]).watch, false);
  });

  it("takes --diff", () => {
    assert.equal(parseArgs(["a.json", "--diff"]).diff, true);
    assert.equal(parseArgs(["a.json"]).diff, false);
  });

  it("rejects --diff together with --strict", () => {
    assert.throws(() => parseArgs(["a.json", "--diff", "--strict"]), /cannot be combined/);
  });

  it("rejects --out together with --stdout", () => {
    assert.throws(() => parseArgs(["a.json", "--out", "x.json", "--stdout"]), UsageError);
  });

  it("rejects --out without a value", () => {
    assert.throws(() => parseArgs(["a.json", "--out"]), /needs a file path/);
  });

  it("requires a file", () => {
    assert.throws(() => parseArgs([]), /missing <file>/);
  });

  it("rejects two files", () => {
    assert.throws(() => parseArgs(["a.json", "b.json"]), /unexpected argument: b.json/);
  });

  it("rejects unknown options", () => {
    assert.throws(() => parseArgs(["a.json", "--yolo"]), /unknown option/);
  });

  it("lets --help through without a file", () => {
    assert.equal(parseArgs(["--help"]).help, true);
  });
});
