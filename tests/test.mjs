// Byte-exact test for main.ts.
// Builds one input buffer covering every required case, runs the program,
// and compares stdout byte-for-byte with the expected buffer.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const main = join(here, "..", "main.ts");

const deep = '{"a":'.repeat(200) + "1" + "}".repeat(200);

// Each entry: [name, inputLineBytes (without the separating \n unless noted),
// kept?]. Lines are joined with \n; the last line gets no trailing \n.
const cases = [
  ["plain object", Buffer.from('{"a":1}'), true],
  ["nested object", Buffer.from('{"a":{"b":[1,{"c":2}]}}'), true],
  ["array", Buffer.from("[1,2,3]"), false],
  ["string", Buffer.from('"hello"'), false],
  ["number", Buffer.from("42"), false],
  ["true", Buffer.from("true"), false],
  ["false", Buffer.from("false"), false],
  ["null", Buffer.from("null"), false],
  ["blank line", Buffer.from(""), false],
  ["spaces-only line", Buffer.from("   \t  "), false],
  ["malformed {", Buffer.from("{"), false],
  ["trailing comma", Buffer.from('{"a":1,}'), false],
  ["leading/trailing spaces and tabs", Buffer.from('  \t{"a": 1}\t '), true],
  // CRLF: the \r belongs to the line; input join adds the \n, expected
  // output keeps \r and adds \n.
  ["CRLF object line", Buffer.from('{"crlf":true}\r'), true],
  [
    "unicode + escapes preserved",
    Buffer.from('{"s":"caf\\u00e9 \\"q\\" \\\\ \\ud83d\\ude00","t":"é😀"}', "utf8"),
    true,
  ],
  ["duplicate keys", Buffer.from('{"a":1,"a":2}'), true],
  ["empty object {}", Buffer.from("{}"), true],
  [
    "invalid UTF-8 inside string",
    Buffer.concat([Buffer.from('{"s":"'), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]),
    false,
  ],
  ["form-feed-padded object", Buffer.from('\f{"a":1}'), false],
  ["vertical-tab-padded object", Buffer.from('\v{"a":1}'), false],
  ["NBSP-padded object", Buffer.from('\u00a0{"a":1}', 'utf8'), false],
  ["huge number value", Buffer.from('{"n":1e999,"m":123456789012345678901234567890}'), true],
  ["deep nesting", Buffer.from(deep), true],
  ["lone-surrogate escape", Buffer.from('{"s":"\\ud800"}'), true],
  ["single quotes", Buffer.from("{'a':1}"), false],
  ["NaN value", Buffer.from('{"a":NaN}'), false],
  ["trailing garbage", Buffer.from('{"a":1} extra'), false],
  ["two values on one line", Buffer.from('{"a":1}{"b":2}'), false],
  // Final line without newline (handled by join: no trailing \n added).
  ["final line without newline", Buffer.from('{"last":true}'), true],
];

function run(input) {
  const dir = mkdtempSync(join(tmpdir(), "jsonl-test-"));
  const file = join(dir, "input.jsonl");
  writeFileSync(file, input);
  return execFileSync(process.execPath, [main, file]);
}

let failures = 0;

// Main mixed-input test.
const input = Buffer.concat(
  cases.flatMap(([, line], i) =>
    i === cases.length - 1 ? [line] : [line, Buffer.from("\n")],
  ),
);
const expected = Buffer.concat(
  cases
    .filter(([, , kept]) => kept)
    .flatMap(([, line]) => [line, Buffer.from("\n")]),
);
const actual = run(input);
if (actual.equals(expected)) {
  console.log(`PASS mixed input (${cases.length} cases, byte-exact)`);
} else {
  failures++;
  console.log("FAIL mixed input");
  console.log("expected:", JSON.stringify(expected.toString("utf8")));
  console.log("actual:  ", JSON.stringify(actual.toString("utf8")));
}
for (const [name, , kept] of cases) {
  console.log(`  case ${kept ? "keep" : "drop"}: ${name}`);
}

// BOM-prefixed first line: dropped; following object kept.
{
  const bomInput = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('{"bom":1}\n{"after":2}\n'),
  ]);
  const out = run(bomInput);
  const want = Buffer.from('{"after":2}\n');
  if (out.equals(want)) {
    console.log("PASS BOM-prefixed first line dropped");
  } else {
    failures++;
    console.log("FAIL BOM:", JSON.stringify(out.toString("utf8")));
  }
}

// Empty file and newline-only file: no output, exit 0.
for (const [name, buf] of [
  ["empty file", Buffer.alloc(0)],
  ["newline-only file", Buffer.from("\n\n\n")],
  ["single object no newline", Buffer.from('{"x":1}')],
]) {
  const out = run(buf);
  const want = name === "single object no newline" ? Buffer.from('{"x":1}\n') : Buffer.alloc(0);
  if (out.equals(want)) {
    console.log(`PASS ${name}`);
  } else {
    failures++;
    console.log(`FAIL ${name}:`, JSON.stringify(out.toString("utf8")));
  }
}

// Missing argument: exit 0, no output (execFileSync throws on non-zero).
{
  const out = execFileSync(process.execPath, [main]);
  if (out.length === 0) {
    console.log("PASS missing argument exits 0 silently");
  } else {
    failures++;
    console.log("FAIL missing argument produced output");
  }
}

if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log("ALL TESTS PASS");
