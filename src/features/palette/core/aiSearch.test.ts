import assert from "node:assert/strict";
import { test } from "vitest";
import type { PaletteNames } from "@shared/palette/names";
import { usableSettings } from "@shared/settings/settingsNames";
import { AI_SEARCH_LIMIT, aiSearchText, findSettings, findView, hitCandidates, nameCandidates, rankCandidates, usableViews, type AiSearchCandidate } from "./aiSearch";

/** 画面 3 つ（ゴミ箱だけ共通にも出す）と、アプリの節 1 つ・プロジェクトの節 2 つ（参照資料だけ共通にも出す）とその欄 */
const names: PaletteNames = {
  views: [
    { id: "files", label: "ファイル", words: ["ふぁいる", "files"] },
    { id: "docker", label: "Docker", words: ["どっかー", "container", "コンテナ"] },
    { id: "trash", label: "ゴミ箱", words: ["ごみばこ", "trash"], common: true },
  ],
  sections: [
    { scope: "app", id: "display", label: "表示", words: ["ひょうじ", "display"] },
    { scope: "project", id: "refs", label: "参照資料", words: ["さんしょうしりょう", "refs"], common: true },
    { scope: "project", id: "github", label: "GitHub", words: ["ぎっとはぶ"] },
  ],
  items: [
    { scope: "app", section: "display", id: "settings.theme", label: "テーマ", words: ["teema", "theme", "ダーク"] },
    { scope: "project", section: "refs", id: "projects.addReference", label: "フォルダ・ファイルを追加", words: ["ついか", "add reference"], common: true },
    { scope: "project", section: "refs", id: "projects.refNote", label: "補足", words: ["ほそく", "note"] },
    { scope: "project", section: "github", id: "github.account", label: "アカウント", words: ["account"], common: true },
  ],
};

const labels = (rows: readonly AiSearchCandidate[]) => rows.map((r) => r.label);

test("usableViews・nameCandidates: 共通のチャットは共通にも出す画面・節・欄だけ（欄は入る節も使えるものだけ。絞り方は ⌘K と同じ usableSettings）。アプリの設定はいつも使える", () => {
  assert.deepEqual(
    usableViews(names.views, true).map((v) => v.id),
    ["trash"],
  );
  assert.equal(usableViews(names.views, false).length, 3);
  // GitHub の節は共通に出さないので、common を付けた欄でも出さない
  assert.deepEqual(
    labels(nameCandidates(names, true)),
    ["ゴミ箱", "表示", "参照資料", "テーマ", "フォルダ・ファイルを追加"],
  );
  assert.equal(nameCandidates(names, false).length, 3 + 3 + 4);
});

test("nameCandidates・rankCandidates: 読み・英語・ひらがなでも当て、名前がぴったりのものを先頭に。開くツールの引数を持つ", () => {
  const all = nameCandidates(names, false);
  const theme = rankCandidates("てーま", all);
  assert.deepEqual(labels(theme), ["テーマ"]);
  assert.deepEqual(theme[0].open, { tool: "open_settings", id: "app:display/settings.theme" });
  assert.equal(theme[0].hint, "設定の「表示」");
  assert.deepEqual(rankCandidates("container", all)[0].open, { tool: "open_tool_view", view: "docker" });
  assert.deepEqual(rankCandidates("参照資料", all)[0].open, { tool: "open_settings", id: "project:refs" });
  // 共通のチャットは、プロジェクトの設定を「共通の設定」と書く
  assert.equal(rankCandidates("ついか", nameCandidates(names, true))[0].hint, "共通の設定の「参照資料」");
  // 名前がぴったりのものは、飛び飛びで当たるものより先（並びは合い方だけ）
  const hits = hitCandidates("コンテナ", "docker", [
    { label: "web", words: ["database"], hint: "Docker", item: "web" },
    { label: "db", hint: "Docker", item: "db" },
  ]);
  assert.deepEqual(labels(rankCandidates("db", hits)), ["db", "web"]);
  assert.deepEqual(rankCandidates("db", hits)[0].open, { tool: "open_tool_view", view: "docker", item: "db" });
  // 点数が同じものは渡した順（設定の名前は、組み立てが機能ごとの束を画面の並びで渡す）
  const twins = hitCandidates("画面", "files", [
    { label: "同じ名前", hint: "先", item: "a" },
    { label: "同じ名前", hint: "後", item: "b" },
  ]);
  assert.deepEqual(rankCandidates("同じ名前", twins).map((c) => c.hint), ["先", "後"]);
  assert.deepEqual(rankCandidates("同じ名前", [...twins].reverse()).map((c) => c.hint), ["後", "先"]);
});

test("aiSearchText: 1 行に 1 件で開くツールと引数を書き、上限を超えた数・読めなかったものの断りを添える。なければ探した範囲を言う", () => {
  const rows = nameCandidates(names, false).slice(0, 2);
  assert.equal(
    aiSearchText("x", rows, ["ゴミ箱は読めませんでした: 失敗"]),
    [
      "「x」で探した結果（2 件。開くときは → の後ろのツールと引数をそのまま使う）:",
      '- 画面「ファイル」（ツールパネル） → open_tool_view view="files"',
      '- 画面「Docker」（ツールパネル） → open_tool_view view="docker"',
      "（ゴミ箱は読めませんでした: 失敗）",
    ].join("\n"),
  );
  const many = Array.from({ length: AI_SEARCH_LIMIT + 3 }, (_, i): AiSearchCandidate => ({ kind: "ゴミ箱", label: `f${i}`, words: [], extras: [], hint: "", open: { tool: "open_tool_view", view: "trash", item: `t${i}` } }));
  const text = aiSearchText("f", many);
  assert.match(text, /^「f」で探した結果（23 件/);
  assert.match(text, /- ゴミ箱「f0」 → open_tool_view view="trash" item="t0"/);
  assert.match(text, /ほかに 3 件（言葉を足すと絞れる）$/);
  assert.match(aiSearchText("zzz", []), /^「zzz」に当たるものはありません（探したのはツールパネルの画面・設定の節と欄・ゴミ箱の中身・Docker のコンテナ/);
});

test("findView: id か名前（大文字と小文字は問わない）で引く。共通のチャットが共通にない画面を頼んだら、それと分かる断り", () => {
  assert.equal(findView(names.views, false, "Docker").id, "docker");
  assert.equal(findView(names.views, false, "ゴミ箱").id, "trash");
  assert.equal(findView(names.views, true, "trash").id, "trash");
  assert.throws(() => findView(names.views, true, "docker"), /共通には「Docker」の画面はありません（共通で開ける画面: ゴミ箱（trash））/);
  assert.throws(() => findView(names.views, false, "nope"), /「nope」という画面はありません（開ける画面: ファイル（files）、Docker（docker）、ゴミ箱（trash））/);
});

test("findSettings: id で節・欄を引く。名前は、ぴったりのものが 1 つだけのとき。なければ探し方を添えて断る", () => {
  assert.deepEqual(findSettings(names, "app:display"), { section: names.sections[0], item: null });
  assert.deepEqual(findSettings(names, "app:display/settings.theme"), { section: names.sections[0], item: names.items[0] });
  assert.deepEqual(findSettings(names, "テーマ"), { section: names.sections[0], item: names.items[0] });
  assert.deepEqual(findSettings(names, "github"), { section: names.sections[2], item: null });
  assert.throws(() => findSettings(names, "app:display/projects.refNote"), /設定「app:display\/projects.refNote」はありません（search_kickoff で探した id をそのまま渡す）/);
  assert.throws(() => findSettings(names, "project:nope"), /設定「project:nope」はありません/);
  // 共通のチャットで使えない節は、使える束から引くので「ない」
  assert.throws(() => findSettings(usableSettings(names, true), "project:github"), /設定「project:github」はありません/);
});
