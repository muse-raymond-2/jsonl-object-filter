// jsonl-object-filter
//
// Reads a JSON Lines file (path given as the single command-line argument)
// and writes to stdout, in input order, exactly those lines that parse as a
// single JSON value whose top level is an object. Kept lines are emitted as
// their original bytes, unchanged, each followed by one "\n" byte.
//
// Byte-level semantics (deliberate decisions):
//
// - The whole file is read as a Buffer and split on byte 0x0A ("\n").
//   A trailing segment after a final "\n" is not an extra line (it would be
//   blank and dropped anyway); a final line without a trailing "\n" still
//   counts as a line.
// - CRLF: for a line ending in "\r\n", the "\r" is part of the original
//   line bytes. JSON.parse accepts a trailing "\r" as JSON whitespace, so
//   an object line passes and is written back with its "\r" followed by
//   "\n" — CRLF is preserved byte-for-byte.
// - Strict UTF-8: each line is decoded with a fatal UTF-8 decoder. A line
//   that is not valid UTF-8 cannot be RFC 8259 JSON text, so it is dropped.
//   (Decoding as latin1 instead would wrongly let invalid bytes hiding
//   inside strings pass through.)
// - BOM: a UTF-8 BOM at the very start of the file is not JSON whitespace,
//   so JSON.parse rejects the first line and it is dropped. The BOM is not
//   stripped: output must be the original bytes, and stripping would change
//   the line. Note TextDecoder strips a BOM by default, so ignoreBOM:true
//   is required to keep it as U+FEFF and let JSON.parse reject the line.
// - Parsing is JSON.parse on the decoded string, keeping only values where
//   typeof value === "object" && value !== null && !Array.isArray(value).
//   This automatically rejects arrays, strings, numbers, booleans, null,
//   malformed JSON, blank/whitespace-only lines, leading/trailing garbage,
//   vertical-tab / form-feed / NBSP padding (none are JSON whitespace),
//   single quotes, trailing commas, NaN/Infinity, and comments.
// - Duplicate keys, huge numbers, deep nesting (within JSON.parse limits),
//   lone-surrogate \u escapes, and the empty object {} all parse as objects
//   and are kept, byte-for-byte.
// - Kept lines are collected as original Buffer slices, each followed by a
//   single "\n" byte, and written with one final stdout write. Collecting
//   pieces (instead of concatenating strings) keeps a 20 MB input fast and
//   guarantees no re-encoding of the original bytes.
// - Exit code is 0. The spec guarantees exactly one valid path argument;
//   a missing argument exits 0 silently rather than crashing.

import { readFileSync } from "node:fs";

const LF = 0x0a;
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function main(): void {
  const path: string | undefined = process.argv[2];
  if (path === undefined || path === "") {
    // Spec guarantees exactly one valid path; guard anyway so a missing
    // argument exits 0 silently instead of throwing a stack trace.
    return;
  }

  const data: Buffer = readFileSync(path);
  const pieces: Buffer[] = [];
  const newline = Buffer.from([LF]);

  let start = 0;
  while (start <= data.length) {
    const idx = data.indexOf(LF, start);
    const end = idx === -1 ? data.length : idx;
    const line: Buffer = data.subarray(start, end);

    if (line.length > 0) {
      let text: string | undefined;
      try {
        text = decoder.decode(line);
      } catch {
        text = undefined; // not valid UTF-8: cannot be JSON text, drop
      }
      if (text !== undefined) {
        let value: unknown;
        let parsed = true;
        try {
          value = JSON.parse(text);
        } catch {
          parsed = false;
        }
        if (
          parsed &&
          typeof value === "object" &&
          value !== null &&
          !Array.isArray(value)
        ) {
          pieces.push(line, newline);
        }
      }
    }

    if (idx === -1) {
      break;
    }
    start = idx + 1;
    if (start === data.length) {
      // Trailing segment after a final "\n" is not an extra line.
      break;
    }
  }

  if (pieces.length > 0) {
    process.stdout.write(Buffer.concat(pieces));
  }
}

main();
