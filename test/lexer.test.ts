import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isSignificant, lexJson } from "../src/lexer.ts";

describe("lexJson", () => {
  it("tokenizes a simple object", () => {
    const tokens = lexJson('{"a": 1}').tokens;
    assert.deepEqual(tokens.map((token) => token.text), ["{", '"a"', ":", " ", "1", "}"]);
    assert.deepEqual(tokens.map((token) => token.kind), ["punctuation", "string", "punctuation", "whitespace", "number", "punctuation"]);
  });

  it("tracks line numbers", () => {
    const tokens = lexJson('{\n  "a": 1,\n  "b": 2\n}').tokens.filter(isSignificant);
    const strings = tokens.filter((token) => token.kind === "string");
    assert.deepEqual(strings.map((token) => [token.text, token.line]), [['"a"', 2], ['"b"', 3]]);
  });

  it("keeps escaped quotes inside a string", () => {
    const tokens = lexJson('"a\\"b"').tokens;
    assert.equal(tokens.length, 1);
    assert.equal(tokens[0].text, '"a\\"b"');
  });

  it("marks single-quoted and smart-quoted strings", () => {
    const tokens = lexJson("'a' \u201Cb\u201D \u2018c\u2019").tokens.filter((token) => token.kind === "string");
    assert.deepEqual(tokens.map((token) => token.quote), ["single", "smart-double", "smart-single"]);
  });

  it("tokenizes // and /* */ comments", () => {
    const tokens = lexJson("// one\n/* two */ 1").tokens;
    assert.deepEqual(tokens.filter((token) => token.kind === "comment").map((token) => token.text), ["// one", "/* two */"]);
  });

  it("reports an unterminated block comment", () => {
    const result = lexJson("/* nope");
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0].message, /unterminated/);
  });

  it("reports an unterminated string", () => {
    assert.match(lexJson('"nope').problems[0].message, /unterminated double-quoted string/);
  });

  it("tokenizes literals, identifiers and numbers", () => {
    const tokens = lexJson("true null NaN Infinity -Infinity foo -1.5e2 +3 .5").tokens.filter((token) => token.kind !== "whitespace");
    assert.deepEqual(tokens.map((token) => [token.kind, token.text]), [
      ["literal", "true"],
      ["literal", "null"],
      ["literal", "NaN"],
      ["literal", "Infinity"],
      ["literal", "-Infinity"],
      ["identifier", "foo"],
      ["number", "-1.5e2"],
      ["number", "+3"],
      ["number", ".5"],
    ]);
  });

  it("reports unexpected characters", () => {
    const result = lexJson("{} @");
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0].message, /unexpected character "@"/);
  });

  it("counts lines across CRLF", () => {
    const tokens = lexJson("{\r\n\r\n}").tokens;
    assert.equal(tokens[tokens.length - 1].line, 3);
  });
});
