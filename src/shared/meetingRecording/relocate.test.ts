import assert from "node:assert/strict";
import { test } from "vitest";
import { relocatedRecordingPaths } from "./relocate";

test("前の録音のフォルダの中のものだけを、いまのフォルダへ読み替える（ほかのフォルダの中の「録音」は利用者のもの）", () => {
  assert.deepEqual(relocatedRecordingPaths("録音/2026-12-13 10-00/2026-12-13 10-00.md"), ["_recordings/2026-12-13 10-00/2026-12-13 10-00.md"]);
  assert.deepEqual(relocatedRecordingPaths("録音"), ["_recordings"]);
  for (const path of ["_recordings/a.md", "会議/録音/a.md", "録音2/a.md"]) assert.deepEqual(relocatedRecordingPaths(path), [], path);
});
