import assert from "node:assert/strict";
import { test } from "vitest";
import type { PaletteItem } from "./paletteItem";
import { arrangePaletteItems, EMPTY_LIMIT, GROUP_LIMIT, type PaletteGroup } from "./arrangeModel";

const item = (key: string, text: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({ key, label: text, text, hint: "", icon: null, ...extra });
const keys = (items: readonly PaletteItem[]) => items.map((i) => i.key);

test("arrangePaletteItems: 何も打たないときは対象の順に 50 件まで、続けて中の文の行", () => {
  const groups: PaletteGroup[] = [
    { id: "project", items: Array.from({ length: 30 }, (_, i) => item(`p${i}`, `project ${i}`)) },
    { id: "chat", items: Array.from({ length: 30 }, (_, i) => item(`c${i}`, `chat ${i}`)) },
  ];
  const all = arrangePaletteItems(groups, [item("m1", "本文")], "");
  assert.equal(all.length, EMPTY_LIMIT + 1);
  assert.equal(all[0].key, "p0");
  assert.equal(all.at(-1)?.key, "m1");
});

test("arrangePaletteItems: 種類の順でなく合い方の点数の順に並べ、名前がぴったりのものは必ず先頭", () => {
  const groups: PaletteGroup[] = [
    { id: "project", items: [item("p-docker-notes", "docker の設定のメモ"), item("p-kickoff", "kickoff")] },
    { id: "chat", items: [item("c-docker", "Docker"), item("c-ock", "mock を直す")] },
    { id: "note", items: [item("n-dkr", "dkr")] },
  ];
  // 「dkr」: ぴったりのノートが先頭（ノートは対象の順で最後でも）、続けて飛び飛びで当たる 2 つ（広がりが同じなので短い名前が上）
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "dkr")), ["n-dkr", "c-docker", "p-docker-notes"]);
  // 「dock」: 名前の頭から当たる 2 つ（短い名前が上）
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "dock")), ["c-docker", "p-docker-notes"]);
  // 「ock」: 途中で当たる行（名前に占める割合が大きい Docker が上）
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "ock")), ["c-docker", "c-ock", "p-docker-notes"]);
});

test("arrangePaletteItems: 飛び飛びで当たった行は、続けて含まれる行より下", () => {
  const groups: PaletteGroup[] = [{ id: "note", items: [item("a", "変更の確認"), item("b", "確定の手順")] }];
  // 「確」は「確定の手順」の頭・「変更の確認」の途中
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "確")), ["b", "a"]);
  // 「変確」は「変更の確認」に飛び飛びで当たる
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "変確")), ["a"]);
});

test("arrangePaletteItems: ほかの言い方（aliases）で当て、右の薄い文は名前より低く当てる", () => {
  const groups: PaletteGroup[] = [
    { id: "chat", items: [item("c1", "設定を直す", { hint: "henkou-app" })] },
    { id: "command", items: [item("v1", "変更", { aliases: ["へんこう", "henkou", "diff"] })] },
  ];
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "henkou")), ["v1", "c1"]);
  assert.deepEqual(keys(arrangePaletteItems(groups, [], "へんこう")), ["v1"]);
});

test("arrangePaletteItems: 対象ごとに 50 件までにして、ほかの対象の行が切れない。中の文は名前の行の下", () => {
  const groups: PaletteGroup[] = [
    { id: "chat", items: Array.from({ length: 80 }, (_, i) => item(`c${i}`, `login ${i}`)) },
    { id: "note", items: [item("n1", "login のメモ")] },
  ];
  const all = arrangePaletteItems(groups, [item("m1", "login の本文")], "login");
  assert.equal(all.filter((i) => i.key.startsWith("c")).length, GROUP_LIMIT);
  assert.ok(all.some((i) => i.key === "n1"));
  assert.equal(all.at(-1)?.key, "m1");
});
