import assert from "node:assert/strict";
import { joinNamings } from "@shared/foundation/pathNames";
import { test } from "vitest";
import { childrenText, daysText, isWaiting, placeText } from "./expiryModel";

test("残りの日数: 0 日は、確かめて消す組なら 30 日たったこと、確認なしの組ならまもなく入ることを書く", () => {
  assert.equal(daysText({ kind: "confirm", days_left: 4 }), "あと 4 日");
  assert.equal(daysText({ kind: "confirm", days_left: 0 }), "30 日たちました");
  assert.equal(daysText({ kind: "auto", days_left: 0 }), "まもなくゴミ箱に入ります");
});

test("「削除する」の相手は、アーカイブしていない・30 日たった組だけ", () => {
  assert.equal(isWaiting({ kind: "confirm", days_left: 0 }), true);
  assert.equal(isWaiting({ kind: "confirm", days_left: 1 }), false);
  assert.equal(isWaiting({ kind: "auto", days_left: 0 }), false);
});

test("一緒に消える子: いなければ出さず、アーカイブ済みの子が混ざれば書く", () => {
  assert.equal(childrenText({ descendant_ids: [], archived_descendants: 0 }), null);
  assert.equal(childrenText({ descendant_ids: [2], archived_descendants: 0 }), "子チャット 1 件も一緒に");
  assert.equal(childrenText({ descendant_ids: [2], archived_descendants: 1 }), "子チャット 1 件（アーカイブ済み）も一緒に");
  assert.equal(childrenText({ descendant_ids: [2, 3, 4], archived_descendants: 1 }), "子チャット 3 件（うち 1 件はアーカイブ済み）も一緒に");
});

test("場所: プロジェクト（アーカイブ済みも書く）とノート", () => {
  const open = { name: "旅行", archived_at: null };
  const naming = joinNamings([{ label: () => null, title: (path) => (path === "_design/design.md" ? "0142 設計" : null) }]);
  assert.equal(placeText({ note_path: "_design/design.md" }, open, naming), "旅行 ・ ノート: 0142 設計");
  assert.equal(placeText({ note_path: null }, open, naming), "旅行");
  assert.equal(placeText({ note_path: "家/買い物メモ.md" }, open, naming), "旅行 ・ ノート: 買い物メモ");
  assert.equal(placeText({ note_path: null }, { name: "旧サイト", archived_at: "2026-12-01T00:00:00Z" }, naming), "旧サイト（アーカイブ済み）");
  assert.equal(placeText({ note_path: null }, undefined, naming), "");
});
