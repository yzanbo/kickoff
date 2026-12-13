import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { diarizerArgs, parseDiarizerOutput } from "./helpers";

const SWIFT_MAIN = path.join(process.cwd(), "native/kickoff-diarizer/Sources/kickoff-diarizer/main.swift");

test("話者分離の引数: 人数を任せるときは --speakers を付けず、外す時間は ms の整数にする", () => {
  assert.deepEqual(diarizerArgs({ audio: "/n/a.m4a", channel: 0, speakers: null, mute: [[1000.4, 2500.6]] }, "/m"), [
    "diarize",
    "--audio",
    "/n/a.m4a",
    "--channel",
    "0",
    "--models",
    "/m",
    "--mute",
    "1000-2501",
  ]);
  assert.deepEqual(diarizerArgs({ audio: "/a", channel: 1, speakers: 3, mute: [] }, "/m").slice(-2), ["--speakers", "3"]);
});

test("話者分離の引数の名前は、補助コマンド（native/kickoff-diarizer）が読む名前と同じ", () => {
  const swift = readFileSync(SWIFT_MAIN, "utf8");
  const flags = diarizerArgs({ audio: "/a", channel: 1, speakers: 2, mute: [[0, 1]] }, "/m").filter((a) => a.startsWith("--"));
  for (const flag of new Set(flags)) assert.ok(swift.includes(`case "${flag}"`), flag);
  assert.ok(swift.includes('case "diarize"'));
  for (const key of ["start_ms", "end_ms", "speaker"]) assert.ok(swift.includes(`"${key}"`), key);
});

test("話者分離の答え: 最後の行の JSON を読み、形の合わない区間と長さのない区間は捨てる", () => {
  const out = [
    "[Profiling] Embedding timings: …",
    JSON.stringify({ turns: [{ start_ms: 0, end_ms: 1200, speaker: 0 }, { start_ms: 1200, end_ms: 1200, speaker: 1 }, { start_ms: "x", end_ms: 2, speaker: 1 }, { start_ms: 1300, end_ms: 4000, speaker: 1 }] }),
    "",
  ].join("\n");
  assert.deepEqual(parseDiarizerOutput(out), [
    { startMs: 0, endMs: 1200, speaker: 0 },
    { startMs: 1300, endMs: 4000, speaker: 1 },
  ]);
  assert.deepEqual(parseDiarizerOutput(JSON.stringify({})), []);
});
