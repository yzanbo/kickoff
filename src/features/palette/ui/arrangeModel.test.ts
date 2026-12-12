import assert from "node:assert/strict";
import { test } from "vitest";
import type { PaletteItem } from "./paletteItem";
import { arrangePaletteItems, GROUP_LIMIT, matchedCount, rankPaletteItems, sectionRows, type PaletteGroup } from "./arrangeModel";

const item = (key: string, text: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({ key, label: text, text, hint: "", icon: null, ...extra });
const keys = (items: readonly PaletteItem[]) => items.map((i) => i.key);

test("arrangePaletteItems: 何も打たないときは名前の行を出さない（最近開いたものは ⌘K が出す）", () => {
  const groups: PaletteGroup[] = [{ id: "project", items: [item("p0", "project 0")] }];
  assert.deepEqual(keys(arrangePaletteItems(groups, "  ")), []);
});

test("arrangePaletteItems: 使い方の点数を合い方の点数に足して並べ、名前がぴったりのものは使い方によらず先頭", () => {
  const groups: PaletteGroup[] = [{ id: "chat", items: [item("a", "dock を直す"), item("b", "dock"), item("c", "docker の設定")] }];
  // 使い方がなければ「dock」（ぴったり）→「dock を直す」（頭から・名前に占める割合が大きい）→「docker の設定」
  assert.deepEqual(keys(arrangePaletteItems(groups, "dock")), ["b", "a", "c"]);
  // よく開く「docker の設定」は同じ合い方（頭から）の行より上へ。ぴったりの「dock」は先頭のまま
  assert.deepEqual(keys(arrangePaletteItems(groups, "dock", (i) => (i.key === "c" ? 20 : 0))), ["b", "c", "a"]);
  assert.deepEqual(keys(arrangePaletteItems(groups, "dock", (i) => (i.key === "a" || i.key === "c" ? 0 : -50))), ["b", "a", "c"]);
  // 使い方が大きければ、飛び飛びの行も途中で当たる行より上に来る
  const dkr: PaletteGroup[] = [{ id: "chat", items: [item("x", "idkr のメモ"), item("y", "Docker")] }];
  assert.deepEqual(keys(arrangePaletteItems(dkr, "dkr")), ["x", "y"]);
  assert.deepEqual(keys(arrangePaletteItems(dkr, "dkr", (i) => (i.key === "y" ? 30 : 0))), ["y", "x"]);
});

test("arrangePaletteItems: ぴったりの行どうしは exactFirst の行を使い方によらず先にし、ぴったりでなければ印を見ない", () => {
  // 同じ番号のタスク（よそのプロジェクトのほうをよく開いていても、ツールバーのプロジェクトのものが先）
  const tasks: PaletteGroup[] = [{ id: "tasks", items: [item("other", "ログインを直す", { aliases: ["0063", "63"] }), item("mine", "⌘K で探す", { aliases: ["0063", "63"], exactFirst: true })] }];
  assert.deepEqual(keys(arrangePaletteItems(tasks, "63", (i) => (i.key === "other" ? 30 : 0))), ["mine", "other"]);
  assert.deepEqual(keys(arrangePaletteItems(tasks, "0063")), ["mine", "other"]);
  // 頭から合うだけのとき（「6」）は印より使い方で並べる
  assert.deepEqual(keys(arrangePaletteItems(tasks, "6", (i) => (i.key === "other" ? 30 : 0))), ["other", "mine"]);
});

test("arrangePaletteItems: 種類の順でなく合い方の点数の順に並べ、名前がぴったりのものは必ず先頭", () => {
  const groups: PaletteGroup[] = [
    { id: "project", items: [item("p-docker-notes", "docker の設定のメモ"), item("p-kickoff", "kickoff")] },
    { id: "chat", items: [item("c-docker", "Docker"), item("c-ock", "mock を直す")] },
    { id: "note", items: [item("n-dkr", "dkr")] },
  ];
  // 「dkr」: ぴったりのノートが先頭（ノートは対象の順で最後でも）、続けて飛び飛びで当たる 2 つ（広がりが同じなので短い名前が上）
  assert.deepEqual(keys(arrangePaletteItems(groups, "dkr")), ["n-dkr", "c-docker", "p-docker-notes"]);
  // 「dock」: 名前の頭から当たる 2 つ（短い名前が上）
  assert.deepEqual(keys(arrangePaletteItems(groups, "dock")), ["c-docker", "p-docker-notes"]);
  // 「ock」: 途中で当たる行（名前に占める割合が大きい Docker が上）
  assert.deepEqual(keys(arrangePaletteItems(groups, "ock")), ["c-docker", "c-ock", "p-docker-notes"]);
});

test("arrangePaletteItems: 飛び飛びで当たった行は、続けて含まれる行より下", () => {
  const groups: PaletteGroup[] = [{ id: "note", items: [item("a", "変更の確認"), item("b", "確定の手順")] }];
  // 「確」は「確定の手順」の頭・「変更の確認」の途中
  assert.deepEqual(keys(arrangePaletteItems(groups, "確")), ["b", "a"]);
  // 「変確」は「変更の確認」に飛び飛びで当たる
  assert.deepEqual(keys(arrangePaletteItems(groups, "変確")), ["a"]);
});

test("arrangePaletteItems: ほかの言い方（aliases）で当て、右の薄い文は名前より低く当てる", () => {
  const groups: PaletteGroup[] = [
    { id: "chat", items: [item("c1", "設定を直す", { hint: "henkou-app" })] },
    { id: "command", items: [item("v1", "変更", { aliases: ["へんこう", "henkou", "diff"] })] },
  ];
  assert.deepEqual(keys(arrangePaletteItems(groups, "henkou")), ["v1", "c1"]);
  assert.deepEqual(keys(arrangePaletteItems(groups, "へんこう")), ["v1"]);
});

test("arrangePaletteItems: 出さない手がかり（ブランチ名・グループ名）でも当て、名前で当たる行より下に置く", () => {
  const groups: PaletteGroup[] = [
    { id: "chat", items: [item("c1", "ログイン画面を直す", { extras: ["feat/login", "直しもの"] }), item("c2", "login の調べ")] },
  ];
  assert.deepEqual(keys(arrangePaletteItems(groups, "login")), ["c2", "c1"]);
  assert.deepEqual(keys(arrangePaletteItems(groups, "feat/log")), ["c1"]);
  assert.deepEqual(keys(arrangePaletteItems(groups, "直しもの")), ["c1"]);
  // 手がかりは飛び飛びで当てない（長いブランチ名の離れた文字で当たらないように）
  assert.deepEqual(keys(arrangePaletteItems(groups, "fln")), []);
});

test("arrangePaletteItems: 対象ごとに 50 件までにして、ほかの対象の行が切れない", () => {
  const groups: PaletteGroup[] = [
    { id: "chat", items: Array.from({ length: 80 }, (_, i) => item(`c${i}`, `login ${i}`)) },
    { id: "note", items: [item("n1", "login のメモ")] },
  ];
  const all = arrangePaletteItems(groups, "login");
  assert.equal(all.filter((i) => i.key.startsWith("c")).length, GROUP_LIMIT);
  assert.ok(all.some((i) => i.key === "n1"));
});

test("rankPaletteItems: 節の中も同じ点数の順（ぴったりが先頭・使い方を足す）で、数は切らない", () => {
  const files = Array.from({ length: 80 }, (_, i) => item(`f${i}`, `login${i}.ts`, { aliases: [`src/login${i}.ts`] }));
  const ranked = rankPaletteItems([...files, item("exact", "login"), item("other", "readme.md")], "login", (i) => (i.key === "f5" ? 30 : 0));
  assert.equal(ranked.length, 81);
  assert.deepEqual(keys(ranked.slice(0, 2)), ["exact", "f5"]);
  // パスで当てる（名前と同じ重さ）
  assert.deepEqual(keys(rankPaletteItems(files.slice(0, 3), "src/login1")), ["f1"]);
});

test("sectionRows: 照合した行の下に、ほかで見つけた行（GitHub の検索）を届いた順に足す（照合で当たった同じ鍵の行・最近開いたものだけの行は出さない）", () => {
  const found = (key: string, text: string): PaletteItem => ({ ...item(key, text), foundOutside: true });
  const rows = sectionRows([item("a", "login fix"), item("b", "readme"), found("z", "本文で当たった"), found("a", "login fix"), found("y", "logout"), { ...item("r", "login old"), recentOnly: true }], "login");
  assert.deepEqual(keys(rows), ["a", "z", "y"]);
  // 照合した行が増えても、ほかで見つけた行はその下に届いた順のまま
  assert.deepEqual(keys(sectionRows([found("z", "x"), found("y", "y"), item("c", "login")], "login")), ["c", "z", "y"]);
});

test("matchedCount: 節に出す行と同じ照合で当たる行を数える（最近開いたものだけの行は数えない）", () => {
  const items = [item("a", "deploy web"), item("b", "テストを足す", { aliases: ["CI #12"] }), item("c", "deploy api", { recentOnly: true }), item("d", "lint")];
  assert.equal(matchedCount(items, "deploy"), 1);
  assert.equal(matchedCount(items, "#12"), 1);
  assert.equal(matchedCount(items, "zzz"), 0);
  assert.equal(matchedCount(items, "dpl"), rankPaletteItems(items.filter((i) => !i.recentOnly), "dpl").length);
});
