import assert from "node:assert/strict";
import { test } from "vitest";
import type { PaletteNames } from "@shared/palette/names";
import type { PaletteOpenRequest } from "@shared/palette/aiOpen";
import type { AiToolGroup } from "@/foundation/core/aiTools/tool";
import { callDef, testTurn } from "@/foundation/core/testing/toolCalls";
import type { PaletteAiItems, PaletteChatPlace, PaletteChats } from "./aiTargets";
import { createPalette } from "./index";

const names: PaletteNames = {
  views: [
    { id: "docker", label: "Docker", words: ["どっかー"] },
    { id: "trash", label: "ゴミ箱", words: ["ごみばこ"], common: true },
  ],
  sections: [
    { scope: "app", id: "display", label: "表示", words: ["ひょうじ"] },
    { scope: "project", id: "basic", label: "基本情報", words: ["きほんじょうほう"], common: true },
    { scope: "project", id: "github", label: "GitHub", words: ["ぎっとはぶ"] },
  ],
  items: [{ scope: "app", section: "display", id: "settings.theme", label: "テーマ", words: ["theme"] }],
};

/** チャット 1 はプロジェクト 7 のワークツリー、2 は共通のチャット（プロジェクトの中身は持ち主が読むもので、palette は見ないので null） */
const places: Record<number, PaletteChatPlace<null>> = {
  1: { project: null, projectId: 7, worktree: "/wt/a", workdir: "/wt/a", common: false },
  2: { project: null, projectId: 1, worktree: null, workdir: "/common", common: true },
};

/** 偽物: ゴミ箱は「メモ.md」と AI に見せないノート（持ち主が外す）、Docker は「db」 */
const trashItems: PaletteAiItems<null> = {
  view: "trash",
  help: "ゴミ箱の ID",
  search: { kind: "ゴミ箱", list: async () => [{ label: "メモ.md", hint: "ゴミ箱・ファイル", item: "t1" }] },
  async resolve(_place, item) {
    if (item !== "t1") throw new Error(`ゴミ箱に「${item}」はありません`);
    return { item: { kind: "trash_item", id: "t1" }, label: "ゴミ箱の「メモ.md」" };
  },
};
const dockerItems: PaletteAiItems<null> = {
  view: "docker",
  help: "サービスの名前",
  search: { kind: "コンテナ", list: async () => [{ label: "db", extras: ["postgres"], hint: "Docker・本体", item: "db@app" }] },
  resolve: async (place, item) => ({ item: { kind: "container", compose: "c", service: item, worktree: place.worktree }, label: `コンテナ「${item}」` }),
};

function setup(items: readonly PaletteAiItems<null>[] = [trashItems, dockerItems]) {
  const feature = createPalette<null>({ names });
  const opened: { chatId: number; request: PaletteOpenRequest }[] = [];
  const chats: PaletteChats<null> = {
    place: (chatId) => {
      const place = places[chatId];
      if (!place) throw new Error("チャットが見つかりません");
      return place;
    },
    open: (chatId, request) => void opened.push({ chatId, request }),
  };
  feature.api.provideChats(chats);
  for (const i of items) feature.api.addAiItems(i);
  const group = (feature.aiTools ?? [])[0] as AiToolGroup;
  const call = (name: string, args: Record<string, unknown>, chatId = 1) => {
    const turn = testTurn({ chatId });
    const def = group.open(turn)?.find((d) => d.name === name);
    if (!def) throw new Error(`ツール ${name} がない`);
    return callDef(def, args, turn);
  };
  return { feature, group, opened, call };
}

test("palette のツール: チャットの所を登録するまでは出さない。同じ画面に 2 つ登録したら投げる。使い方の文に item の書き方を並べる", () => {
  const feature = createPalette<null>({ names });
  const group = (feature.aiTools ?? [])[0] as AiToolGroup;
  assert.equal(group.open(testTurn()), null);
  const { group: ready, feature: withItems } = setup();
  assert.deepEqual(
    ready.open(testTurn())?.map((d) => [d.name, d.readOnly, d.auto]),
    [
      ["search_kickoff", true, true],
      ["open_tool_view", false, true],
      ["open_settings", false, true],
    ],
  );
  assert.throws(() => withItems.api.addAiItems({ ...trashItems }), /画面「trash」の 1 件はもう登録してある/);
  const text = typeof ready.instructions === "function" ? ready.instructions(testTurn()).join("\n") : "";
  assert.match(text, /Docker（docker）はサービスの名前。ゴミ箱（trash）はゴミ箱の ID/);
});

test("search_kickoff: 画面・設定と持ち主の 1 件を合い方の順で返し、開く引数を添える。共通のチャットは共通にある画面の分だけ読む", async () => {
  const { call } = setup();
  const docker = await call("search_kickoff", { query: "db" });
  assert.match(docker, /- コンテナ「db」（Docker・本体） → open_tool_view view="docker" item="db@app"/);
  const theme = await call("search_kickoff", { query: "theme" });
  assert.match(theme, /- 設定の欄「テーマ」（設定の「表示」） → open_settings id="app:display\/settings.theme"/);
  // 共通のチャット: Docker の画面は共通にないので、コンテナを読まず、GitHub の節も出さない
  assert.match(await call("search_kickoff", { query: "メモ" }, 2), /ゴミ箱「メモ.md」/);
  assert.match(await call("search_kickoff", { query: "db" }, 2), /に当たるものはありません/);
  assert.match(await call("search_kickoff", { query: "github" }, 2), /に当たるものはありません/);
});

test("search_kickoff: 持ち主が読めなかったものは断りを添え、ほかの結果は返す", async () => {
  const broken: PaletteAiItems<null> = { ...dockerItems, search: { kind: "コンテナ", list: () => Promise.reject(new Error("docker が動いていない")) } };
  const { call } = setup([trashItems, broken]);
  const text = await call("search_kickoff", { query: "ごみばこ" });
  assert.match(text, /- 画面「ゴミ箱」（ツールパネル） → open_tool_view view="trash"/);
  assert.match(text, /（コンテナは読めませんでした: docker が動いていない）$/);
});

test("open_tool_view: チャットのプロジェクトと作業場所で、持ち主が引いた 1 件を選んで開くよう頼む。引けなければ断り、頼まない", async () => {
  const { call, opened } = setup();
  assert.equal(await call("open_tool_view", { view: "Docker", item: "db" }), "ツールパネルの「Docker」でコンテナ「db」を選んだ状態を開くよう、画面に頼みました（開けたかは返りません）。");
  assert.deepEqual(opened.at(-1), {
    chatId: 1,
    request: { kind: "tool_view", project_id: 7, worktree: "/wt/a", view: "docker", item: { kind: "container", compose: "c", service: "db", worktree: "/wt/a" } },
  });
  assert.equal(await call("open_tool_view", { view: "trash" }), "ツールパネルの「ゴミ箱」を開くよう、画面に頼みました（開けたかは返りません）。");
  assert.deepEqual(opened.at(-1)?.request, { kind: "tool_view", project_id: 7, worktree: "/wt/a", view: "trash", item: null });
  const before = opened.length;
  await assert.rejects(call("open_tool_view", { view: "trash", item: "hidden" }), /ゴミ箱に「hidden」はありません/);
  await assert.rejects(call("open_tool_view", { view: "docker", item: "db" }, 2), /共通には「Docker」の画面はありません/);
  assert.equal(opened.length, before);
});

test("open_tool_view: 1 件を選べない画面に item を渡したら断る", async () => {
  const { call } = setup([trashItems]);
  await assert.rejects(call("open_tool_view", { view: "docker", item: "db" }), /「Docker」の画面では 1 件を選べません（item を省いて画面だけを開く）/);
});

test("open_settings: アプリの設定は project_id なし、プロジェクトの設定はチャットのプロジェクトで頼む。共通のチャットは共通にある節だけ", async () => {
  const { call, opened } = setup();
  assert.equal(await call("open_settings", { id: "app:display/settings.theme" }), "設定の「表示」の「テーマ」を開くよう、画面に頼みました（開けたかは返りません）。");
  assert.deepEqual(opened.at(-1)?.request, { kind: "settings", project_id: null, section: "display", item: "settings.theme" });
  assert.equal(await call("open_settings", { id: "基本情報" }, 2), "共通の設定の「基本情報」を開くよう、画面に頼みました（開けたかは返りません）。");
  assert.deepEqual(opened.at(-1)?.request, { kind: "settings", project_id: 1, section: "basic", item: null });
  await assert.rejects(call("open_settings", { id: "project:github" }, 2), /設定「project:github」はありません/);
});
