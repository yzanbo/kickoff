import assert from "node:assert/strict";
import { test } from "vitest";
import { dropEffectFor, planRefDrop, REF_DROP_REFUSALS as R, refDropHint, refusalHint, taskDragOf, urlsOf } from "./refDropModel";

const own = { projectId: 1, number: 63 };
/** Kickoff の画面の出どころ（開発版の dev サーバー） */
const app = "http://localhost:5173";

test("planRefDrop: このプロジェクトのノート・ファイル・フォルダは何件でもまとめて足し、もうある先と落としたものの中の重なりは足さない", () => {
  const existing = [{ kind: "note" as const, target: "_design/画面.md" }];
  assert.deepEqual(planRefDrop({ kind: "note", projectId: 1, area: "notes", paths: ["_design/画面.md", "設計", "メモ.md"] }, own, existing, app), {
    add: [
      { kind: "note", target: "設計" },
      { kind: "note", target: "メモ.md" },
    ],
    refused: [{ kind: "note", target: "_design/画面.md", reason: R.already }],
  });
  assert.deepEqual(planRefDrop({ kind: "file", projectId: 1, paths: ["src", "src/a.ts", "src"] }, own, [], app), {
    add: [
      { kind: "file", target: "src" },
      { kind: "file", target: "src/a.ts" },
    ],
    refused: [{ kind: "file", target: "src", reason: R.already }],
  });
});

test("planRefDrop: ほかのプロジェクト（共通を含む）のノート・ファイルと AI に見せないノートは、理由を添えて足さない", () => {
  assert.deepEqual(planRefDrop({ kind: "note", projectId: 2, area: "notes", paths: ["a.md"] }, own, [], app).refused, [{ kind: "note", target: "a.md", reason: R.otherNotes }]);
  // AI に見せないノートは同じプロジェクトのものでも足さない（参考資料は AI にも見せる）
  assert.deepEqual(planRefDrop({ kind: "note", projectId: 1, area: "ai_hidden", paths: ["秘密.md"] }, own, [], app).refused, [{ kind: "note", target: "秘密.md", reason: R.aiHidden }]);
  assert.deepEqual(planRefDrop({ kind: "file", projectId: 2, paths: ["src/a.ts"] }, own, [], app).refused, [{ kind: "file", target: "src/a.ts", reason: R.otherFiles }]);
});

test("planRefDrop: タスクは同じプロジェクトなら番号、ほかのプロジェクトは「ID:番号」で足し、タスク自身は足さない", () => {
  assert.deepEqual(planRefDrop({ kind: "task", projectId: 1, number: 12 }, own, [], app).add, [{ kind: "task", target: "12" }]);
  assert.deepEqual(planRefDrop({ kind: "task", projectId: 7, number: 63 }, own, [], app).add, [{ kind: "task", target: "7:63" }]);
  assert.deepEqual(planRefDrop({ kind: "task", projectId: 1, number: 63 }, own, [], app).refused, [{ kind: "task", target: "63", reason: R.self }]);
  assert.deepEqual(planRefDrop({ kind: "task", projectId: 7, number: 12 }, own, [{ kind: "task", target: "7:12" }], app).refused, [{ kind: "task", target: "7:12", reason: R.already }]);
});

test("planRefDrop: チャットはどのプロジェクトのものも足し、URL はコアと同じ形にそろえて比べる（http・https でないもの・Kickoff の画面の中のリンクは足さない）", () => {
  assert.deepEqual(planRefDrop({ kind: "chat", ids: [5, 8] }, own, [{ kind: "chat", target: "8" }], app), {
    add: [{ kind: "chat", target: "5" }],
    refused: [{ kind: "chat", target: "8", reason: R.already }],
  });
  const urls = ["https://Example.com", "https://example.com/a", "file:///etc/hosts", `${app}/#/projects/1/chats/8`, "http://localhost:3000/docs"];
  assert.deepEqual(planRefDrop({ kind: "url", urls }, own, [{ kind: "url", target: "https://example.com/" }], app), {
    // ほかのポートの localhost（作っているアプリの開発サーバーなど）は足せる
    add: [
      { kind: "url", target: "https://example.com/a" },
      { kind: "url", target: "http://localhost:3000/docs" },
    ],
    refused: [
      { kind: "url", target: "https://example.com/", reason: R.already },
      { kind: "url", target: "file:///etc/hosts", reason: R.notWeb },
      { kind: "url", target: `${app}/#/projects/1/chats/8`, reason: R.app },
    ],
  });
});

test("urlsOf: text/uri-list の行を URL の並びにする（注釈・空の行・重なりは除く）", () => {
  assert.deepEqual(urlsOf("# 注釈\r\nhttps://a.example/\r\n\r\nhttps://b.example/x\nhttps://a.example/\n"), ["https://a.example/", "https://b.example/x"]);
  assert.deepEqual(urlsOf(""), []);
});

test("refusalHint・refDropHint: 1 つも足せなければ落とせない理由、一部なら件数と理由の知らせ、中身が分からなければ出さない", () => {
  assert.equal(refusalHint([]), null);
  assert.equal(refusalHint([{ reason: R.already }, { reason: R.already }]), R.already);
  assert.equal(refusalHint([{ reason: R.self }, { reason: R.already }]), `${R.self}など`);
  const blocked = planRefDrop({ kind: "note", projectId: 2, area: "notes", paths: ["a.md", "b.md"] }, own, [], app);
  assert.deepEqual(refDropHint(blocked), { tone: "blocked", text: R.otherNotes });
  const partly = planRefDrop({ kind: "chat", ids: [5, 8] }, own, [{ kind: "chat", target: "8" }], app);
  assert.deepEqual(refDropHint(partly), { tone: "note", text: `1 件は足しません（${R.already}）` });
  assert.equal(refDropHint(planRefDrop({ kind: "chat", ids: [5] }, own, [], app)), null);
  assert.equal(refDropHint(null), null);
});

test("dropEffectFor: 運ぶ側が許す扱いから選ぶ（Kickoff の中の物は move、外のリンクは copy か link）", () => {
  assert.equal(dropEffectFor("move"), "move");
  assert.equal(dropEffectFor("copyLink"), "copy");
  assert.equal(dropEffectFor("all"), "copy");
  assert.equal(dropEffectFor("link"), "link");
  assert.equal(dropEffectFor("uninitialized"), "copy");
});

test("taskDragOf: タスクの行のドラッグの中身を読む（形が合わなければ undefined）", () => {
  assert.deepEqual(taskDragOf({ projectId: 3, number: 12 }), { projectId: 3, number: 12 });
  assert.equal(taskDragOf({ projectId: 3, number: 0 }), undefined);
  assert.equal(taskDragOf({ projectId: "3", number: 12 }), undefined);
  assert.equal(taskDragOf(null), undefined);
});
