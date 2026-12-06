import assert from "node:assert/strict";
import { test } from "vitest";
import { makeShortcutRow } from "@shared/settings/testing";
import { AiToolRegistry } from "@/foundation/core/aiTools/registry";
import { callTool, testTurn } from "@/foundation/core/testing/toolCalls";
import { ShortcutsRegistry, shortcutsText } from "./shortcuts";
import { shortcutsToolGroup } from "./tools";

/** 設定の欄と同じ並びの一覧（変えた行・変えられない行・1〜9 をまとめた行を含む） */
const rows = [
  makeShortcutRow({ group: "探す・移動", title: "検索・移動", keys: ["⌘K"] }),
  makeShortcutRow({ title: "新しいチャット", keys: ["⌘N"], default_keys: ["⌘N", "⌘T"], changed: true }),
  makeShortcutRow({ group: "チャット欄", title: "送る", where: "チャット欄", keys: ["Enter"] }),
  makeShortcutRow({ group: "チャット欄", title: "改行", where: "文を書く欄", keys: ["⇧Enter"], changeable: false }),
  makeShortcutRow({ group: "プロジェクト・サイドバー", title: "n 番目のプロジェクト", keys: ["⌃1〜⌃9"], each_keys: ["⌃1", "⌃2", "⌃3"] }),
];

test("shortcutsText: まとまりごとに、キー・効く場所・変えた行の既定・変えられない印を並べる", () => {
  assert.equal(
    shortcutsText(rows),
    [
      "ショートカット 5 件。うち 1 件は利用者が既定から変えた。キーは Mac の記号（⌘ Command・⌥ Option・⌃ Control・⇧ Shift）で、「（）」は効く場所。",
      "## 探す・移動",
      "- 検索・移動: ⌘K（どこでも）",
      "## チャット",
      "- 新しいチャット: ⌘N（どこでも）［変えた。既定は ⌘N / ⌘T］",
      "## チャット欄",
      "- 送る: Enter（チャット欄）",
      "- 改行: ⇧Enter（文を書く欄）［変えられない］",
      "## プロジェクト・サイドバー",
      "- n 番目のプロジェクト: ⌃1〜⌃9（どこでも）",
    ].join("\n"),
  );
});

test("shortcutsText: 名前・効く場所・まとまり・キーで絞り、変えたものだけにもできる。合わなければそう返す", () => {
  const titles = (query: string, changedOnly = false) => [...shortcutsText(rows, { query, changedOnly }).matchAll(/^- (.+?):/gm)].map((m) => m.at(1));
  assert.deepEqual(titles("チャット欄"), ["送る", "改行"]);
  assert.deepEqual(titles("cmd k"), ["検索・移動"]);
  // キーの名前だけなら修飾キーによらない（「Enter」で ⇧Enter も出る）
  assert.deepEqual(titles("K"), ["検索・移動"]);
  assert.deepEqual(titles("enter"), ["送る", "改行"]);
  // 1〜9 をまとめた行は 1 つずつのキーで探せる
  assert.deepEqual(titles("⌃2"), ["n 番目のプロジェクト"]);
  assert.deepEqual(titles("", true), ["新しいチャット"]);
  assert.match(shortcutsText(rows, { query: "送る" }), /^ショートカット 1 件（「送る」に合うもの）。/);
  assert.equal(shortcutsText(rows, { query: "送る", changedOnly: true }), "「送る」に合うもののうち既定から変えたものはありません。");
  // 「変えたものだけ」で絞ったときは、変えた件数を繰り返さない
  assert.doesNotMatch(shortcutsText(rows, { changedOnly: true }), /うち/);
  assert.equal(shortcutsText([]), "ショートカットはありません。");
});

test("list_shortcuts: 画面が知らせた最後の一覧を読む（知らせる前はそう返す）。読むだけのツール", async () => {
  const shortcuts = new ShortcutsRegistry();
  const servers = new AiToolRegistry([shortcutsToolGroup(shortcuts)]).serversFor(testTurn());
  // 読むだけなので、聞かずに使わせる
  assert.deepEqual(
    servers.map((s) => [s.name, s.tools.map((t) => [t.name, t.annotations?.readOnlyHint]), s.autoAllow]),
    [["kickoff_chat", [["list_shortcuts", true]], ["list_shortcuts"]]],
  );
  assert.match(await callTool(servers, "list_shortcuts"), /まだショートカットを知らせていません/);
  shortcuts.report(rows);
  // 次の知らせで置き換える
  shortcuts.report(rows.slice(0, 2));
  assert.deepEqual(shortcuts.read(), rows.slice(0, 2));
  const changed = await callTool(servers, "list_shortcuts", { changed_only: true });
  assert.match(changed, /新しいチャット: ⌘N（どこでも）［変えた。既定は ⌘N \/ ⌘T］/);
  assert.doesNotMatch(changed, /検索・移動/);
  assert.match(await callTool(servers, "list_shortcuts", { query: "検索" }), /^ショートカット 1 件（「検索」に合うもの）。/);
});
