import assert from "node:assert/strict";
import { test } from "vitest";
import { allDbSections, connectionRowTip } from "./allDbModel";

test("全 DB の欄: いちばん上に共通の接続（開いて始める）、その下にプロジェクトを渡した順で（閉じて始める）。共通が分からなければ上の欄は作らない", () => {
  const projects = [
    { id: 3, name: "アプリ" },
    { id: 1, name: "メモ帳" },
  ];
  assert.deepEqual(
    allDbSections({ id: 9 }, projects).map((s) => [s.foldKey, s.projectId, s.title, s.common, s.defaultOpen]),
    [
      ["common", 9, "共通の接続", true, true],
      ["p3", 3, "アプリ", false, false],
      ["p1", 1, "メモ帳", false, false],
    ],
  );
  assert.deepEqual(
    allDbSections(null, projects).map((s) => s.foldKey),
    ["p3", "p1"],
  );
});

test("全 DB の行の説明: 名前・種類・環境と、右クリックで接続のメニュー", () => {
  assert.equal(connectionRowTip({ name: "本番", engine: "postgres", environment: "production" }), "本番（PostgreSQL · 本番）を右の DB クライアントで開く。右クリックで接続のメニュー");
});
