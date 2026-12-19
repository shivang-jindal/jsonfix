import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { repairJson } from "../src/repair.ts";

describe("repairJson", () => {
  it("removes a trailing comma in an object", () => {
    const result = repairJson('{"a": 1,}');
    assert.equal(result.ok, true);
    assert.equal(result.output, '{"a": 1}');
    assert.match(result.changes[0].action, /trailing comma/);
  });

  it("removes a trailing comma in an array", () => {
    assert.equal(repairJson("[1, 2, ]").output, "[1, 2 ]");
  });

  it("converts single-quoted strings", () => {
    const result = repairJson("{'a': 'b'}");
    assert.equal(result.output, '{"a": "b"}');
    assert.equal(result.changes.length, 2);
  });

  it("decodes escaped quotes in single-quoted strings", () => {
    assert.equal(repairJson("'it\\'s'").output, '"it\'s"');
  });

  it("keeps unknown escapes visible", () => {
    assert.equal(repairJson("'a\\qb'").output, '"a\\\\qb"');
  });

  it("quotes unquoted keys", () => {
    const result = repairJson("{a: 1, b_2: 2}");
    assert.equal(result.output, '{"a": 1, "b_2": 2}');
    assert.match(result.changes[0].action, /unquoted key/);
  });

  it("quotes numeric keys", () => {
    assert.equal(repairJson("{1: 2}").output, '{"1": 2}');
  });

  it("removes comments", () => {
    const result = repairJson('{\n  // note\n  "a": 1\n}');
    assert.equal(result.ok, true);
    assert.ok(!result.output?.includes("note"));
    assert.doesNotThrow(() => JSON.parse(result.output ?? ""));
  });

  it("removes a UTF-8 BOM", () => {
    const result = repairJson('\uFEFF{"a": 1}');
    assert.equal(result.output, '{"a": 1}');
    assert.match(result.changes[0].action, /BOM/);
  });

  it("converts smart quotes", () => {
    assert.equal(repairJson("{\u201Ca\u201D: \u2018b\u2019}").output, '{"a": "b"}');
  });

  it("replaces NaN and Infinity with null and says so", () => {
    const result = repairJson("[NaN, Infinity, -Infinity]");
    assert.equal(result.output, "[null, null, null]");
    assert.equal(result.changes.length, 3);
    assert.ok(result.changes.every((change) => /JSON cannot represent/.test(change.action)));
  });

  it("converts Python literals", () => {
    assert.equal(repairJson("[True, False, None]").output, "[true, false, null]");
  });

  it("keeps the original layout", () => {
    const input = '{\n    "a": 1,\n    "b": [1, 2,],\n}\n';
    const result = repairJson(input);
    assert.equal(result.output, '{\n    "a": 1,\n    "b": [1, 2]\n}\n');
  });

  it("preserves CRLF", () => {
    assert.equal(repairJson('{\r\n  "a": 1,\r\n}').output, '{\r\n  "a": 1\r\n}');
  });

  it("leaves valid JSON byte-for-byte unchanged", () => {
    const input = '{ "a": [1, 2], "b": "x" }\n';
    const result = repairJson(input);
    assert.equal(result.output, input);
    assert.deepEqual(result.changes, []);
  });

  it("does not treat // inside a string as a comment", () => {
    const input = '{"url": "http://example.com"}';
    assert.equal(repairJson(input).output, input);
  });

  it("warns about duplicate keys", () => {
    const result = repairJson('{"a": 1, "a": 2}');
    assert.equal(result.ok, true);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0].action, /duplicate key "a"/);
  });

  it("reports line numbers for each change", () => {
    const result = repairJson('{\n  "a": 1,\n  "b": 2,\n}');
    assert.deepEqual(result.changes.map((change) => change.line), [3]);
  });

  it("fixes nested structures in one pass", () => {
    const result = repairJson("{a: {b: 'c',}, d: [1,2,],}");
    assert.equal(result.output, '{"a": {"b": "c"}, "d": [1,2]}');
  });

  it("refuses to output when the result would still be invalid", () => {
    const result = repairJson('{"a": }');
    assert.equal(result.ok, false);
    assert.equal(result.output, null);
    assert.match(result.problems[0].action, /still invalid/);
  });

  it("refuses bare words instead of guessing", () => {
    const result = repairJson('{"a": undefined}');
    assert.equal(result.ok, false);
    assert.equal(result.output, null);
    assert.match(result.problems[0].action, /cannot be fixed safely/);
  });

  it("reports empty input", () => {
    const result = repairJson("");
    assert.equal(result.ok, false);
    assert.equal(result.output, null);
  });

  it("reports an unterminated string", () => {
    const result = repairJson('{"a": "nope');
    assert.equal(result.ok, false);
    assert.match(result.problems[0].action, /unterminated/);
  });

  it("reports an unterminated comment", () => {
    const result = repairJson("{} /* nope");
    assert.equal(result.ok, false);
    assert.match(result.problems[0].action, /unterminated/);
  });

  it("never evaluates the input", () => {
    const result = repairJson('{"a": process.exit(1)}');
    assert.equal(result.ok, false);
    assert.equal(result.output, null);
  });
});
