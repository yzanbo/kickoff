import assert from "node:assert/strict";
import { test } from "vitest";
import { createFoldCache } from "@shared/foundation/search/nameMatch";
import { RECENT_HEADING } from "./idleModel";
import { paletteList, type PaletteListInput, type Reported } from "./listModel";
import type { PaletteItem } from "./paletteItem";
import { recentKey, type RecentEntry } from "./recentModel";
import { withFamily, type PaletteSection, type SourceRows } from "./sources";

const item = (key: string, text: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({ key, label: text, text, hint: "", icon: null, ...extra });
const keys = (items: readonly PaletteItem[]) => items.map((i) => i.key);
const named = (id: string, order: number, idleHeading?: string) => withFamily({ id, label: id, order, ...(idleHeading ? { idleHeading } : {}), useItems: () => [] });
const inView = (id: string, order: number) => withFamily({ id, label: id, order, useSection: () => ({ items: [] }) });
const text = (id: string, order: number) => withFamily({ id, label: id, order, search: async () => [] });
const sent = (value: SourceRows, query: string): Reported => ({ value, query });
const section = (items: readonly PaletteItem[], extra: Partial<PaletteSection> = {}): PaletteSection => ({ items, ...extra });
const entry = (kind: string, id: string, at: number): RecentEntry => ({ kind, id, projectId: 1, at, weight: 1 });

function input(over: Partial<PaletteListInput>): PaletteListInput {
  return { sources: [], targets: [], query: "", viewQuery: "", reports: {}, texts: [], recents: [], picks: [], now: 0, shown: [], more: false, onMore: () => {}, sizes: {}, onSize: () => {}, cache: createFoldCache(), ...over };
}

test("paletteList: 届き直したかは、ON の名前の対象をいまの打った言葉で、画面の中の対象をいまの探す言葉で見る（OFF・中の文の対象は見ない）", () => {
  const sources = [named("chats", 10), named("tasks", 20), inView("files", 100), text("noteText", 300)];
  // 1 文字では節を出さない（探す言葉は空）。tasks は OFF
  const at = (reports: PaletteListInput["reports"]) => paletteList(input({ sources, targets: ["chats", "files", "noteText"], query: "d", viewQuery: "", reports })).caughtUp;
  assert.equal(at({}), false);
  assert.equal(at({ chats: sent([], "d") }), false);
  assert.equal(at({ chats: sent([], "d"), files: sent(section([]), "") }), true);
  // 名前の行が前の言葉のまま・節が打った言葉で届いた（探す言葉で届いていない）
  assert.equal(at({ chats: sent([], ""), files: sent(section([]), "") }), false);
  assert.equal(at({ chats: sent([], "d"), files: sent(section([]), "d") }), false);
});

test("paletteList: 打ったときは名前の行（合い方の順。最近開いたものにだけ出す行と OFF の対象は除く）→ 画面の中のものの節（見出し付き）→ 中の文の行", () => {
  const sources = [named("chats", 10), named("tasks", 20), inView("files", 100), text("noteText", 300)];
  const list = paletteList(
    input({
      sources,
      targets: ["chats", "files", "noteText"],
      query: "dock",
      viewQuery: "dock",
      reports: {
        chats: sent([item("c1", "docker の設定"), item("c2", "dock"), item("c3", "dock のメモ", { recentOnly: true }), item("c4", "関係ない")], "dock"),
        tasks: sent([item("t1", "dock")], "dock"),
        files: sent(section([item("f1", "src/dock.ts"), item("f2", "README.md")]), "dock"),
      },
      texts: [item("x1", "dock と書いたノート")],
    }),
  );
  assert.deepEqual(keys(list.items), ["c2", "c1", "f1", "x1"]);
  // 節の見出しは節の先頭の行の前
  assert.deepEqual([...list.heads.keys()], [2]);
  assert.equal(list.caughtUp, true);
});

test("paletteList: 何も打たないときは最近開いたもの（名前の行と節の行から引く）、その下に見出しを持つ対象の行。OFF の対象の行は引かない", () => {
  const sources = [named("views", 10, "このプロジェクトの画面"), named("chats", 20), named("tasks", 30), inView("files", 100)];
  const ref = (kind: string, id: string) => ({ recent: { kind, id, projectId: 1 } });
  const reports = {
    views: sent([item("v1", "変更"), item("v2", "全 GitHub", { recentOnly: true })], ""),
    chats: sent([item("c1", "ログインを直す", ref("chat", "1"))], ""),
    tasks: sent([item("t1", "⌘K で探す", ref("task", "7"))], ""),
    files: sent(section([item("f1", "a.ts", ref("file", "a.ts"))]), ""),
  };
  // 新しい順: OFF のタスク・チャット・ファイル・もう開けない（行のない）チャット
  const recents = [entry("task", "7", 4), entry("chat", "1", 3), entry("file", "a.ts", 2), entry("chat", "9", 1)];
  const at = (shown: readonly string[]) => paletteList(input({ sources, targets: ["views", "chats", "files"], reports, recents, shown }));
  const list = at([]);
  assert.deepEqual(keys(list.items), ["c1", "f1", "views-idle-v1"]);
  assert.deepEqual([...list.heads], [
    [0, RECENT_HEADING],
    [2, "このプロジェクトの画面"],
  ]);
  // いま見ているものは最近開いたものから除く
  assert.deepEqual(keys(at([recentKey({ kind: "file", id: "a.ts", projectId: 1 })]).items), ["c1", "views-idle-v1"]);
});

test("paletteList: 読み込んでいる節があるかは ON の対象の節だけで見る", () => {
  const sources = [inView("files", 100), inView("commits", 110)];
  const at = (files: PaletteSection) => paletteList(input({ sources, targets: ["files"], query: "ab", viewQuery: "ab", reports: { files: sent(files, "ab"), commits: sent(section([], { loading: true }), "ab") } })).sectionsLoading;
  assert.equal(at(section([])), false);
  assert.equal(at(section([], { loading: true })), true);
});
