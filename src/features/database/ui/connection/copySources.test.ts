import assert from "node:assert/strict";
import { test } from "vitest";
import { copySourceProjects, copySourcesOf } from "./copySources";

test("写す元の一覧: 接続のあるプロジェクトだけを並べ、読めなかったプロジェクトは名前を返す（黙って消さない）", () => {
  const a = { id: 1, name: "A" };
  const b = { id: 2, name: "B" };
  const c = { id: 3, name: "C" };
  const sources = copySourcesOf([
    { project: a, connections: [{ id: 10 }] },
    { project: b, connections: [] },
    { project: c, connections: null },
  ]);
  assert.deepEqual(sources.groups, [{ project: a, connections: [{ id: 10 }] }]);
  assert.deepEqual(sources.failed, ["C"]);
});

test("写す元のプロジェクト: いちばん上に共通（組の名前は「共通の接続」）、その下にアーカイブしていない利用者のプロジェクトを渡した順で。写す先は出さない", () => {
  const projects = [
    { id: 3, name: "アプリ", kind: null, archived_at: null },
    { id: 9, name: "共通", kind: "common" as const, archived_at: null },
    { id: 4, name: "しまった", kind: null, archived_at: "2026-01-01T00:00:00.000Z" },
    { id: 1, name: "メモ帳", kind: null, archived_at: null },
  ];
  assert.deepEqual(copySourceProjects(projects, 1), [
    { id: 9, name: "共通の接続" },
    { id: 3, name: "アプリ" },
  ]);
  // 共通の欄で開いたら、共通の組は出さない（写す先と同じ）
  assert.deepEqual(copySourceProjects(projects, 9), [
    { id: 3, name: "アプリ" },
    { id: 1, name: "メモ帳" },
  ]);
});
