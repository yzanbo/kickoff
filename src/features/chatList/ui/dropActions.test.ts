import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { COMMON_WORKDIR_LABEL } from "@shared/projects/kinds";
import { makeProject } from "@shared/projects/testing";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { ToastHost } from "@/foundation/ui/kit/toast";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { defineSurface } from "@/features/panel/ui";
import { useTestPanelStore } from "@/features/panel/ui/testing";
import { emptyRead, loadKnownChats } from "@/features/chat/ui/testing";
import { loadProjects } from "@/features/projects/ui/testing";
import { archiveDroppedChats, dropChatsToGroup, moveChatsToGroup } from "./dropActions";
import type { GroupDropPlan } from "./dropPlan";

installMemoryStorage();
configureRouter({ projectViews: ["board"], defaultView: "board", allViews: ["projects"], defaultAllView: "projects" });

const GROUPS = [makeGroup(4), makeGroup(5)];
const plan = (patch: Partial<GroupDropPlan<Chat>>): GroupDropPlan<Chat> => ({ move: [], restore: [], detach: [], foreign: [], ...patch });

const archived = makeChat(6, { archived_at: "2026-12-01T00:00:00Z" });
const child = makeChat(2, { parent_chat_id: 1 });
const archivedChild = makeChat(3, { parent_chat_id: 1, archived_at: "2026-12-01T00:00:00Z" });
const foreign = makeChat(20, { project_id: 2 });
const foreignArchived = makeChat(21, { project_id: 2, archived_at: "2026-12-01T00:00:00Z" });

/** 確かめてから扱うもの（1 件ずつと、まとめて）: 落とすもの・確かめの題・グループ 4 へ落としたときにコアに頼む変更 */
const ASKED: [string, GroupDropPlan<Chat>, string, string[]][] = [
  ["アーカイブ済みの 1 件", plan({ restore: [archived] }), "チャット「チャット6」をアーカイブから戻しますか？", ['PATCH /api/chats/6 {"archived":false,"group_id":4}']],
  ["子チャットの 1 件", plan({ detach: [child] }), "「チャット2」を親チャットから外しますか？", ['POST /api/chats/2/detach {"parent_chat_id":null,"group_id":4}']],
  [
    "アーカイブ済みの子チャットの 1 件",
    plan({ restore: [archivedChild], detach: [archivedChild] }),
    "「チャット3」を親チャットから外しますか？",
    ['POST /api/chats/3/detach {"parent_chat_id":null,"group_id":4,"archived":false}'],
  ],
  ["先祖についていくアーカイブ済みの子チャットだけ", plan({ restore: [archivedChild] }), "チャット「チャット3」をアーカイブから戻しますか？", ['PATCH /api/chats/3 {"archived":false}']],
  [
    "アーカイブ済みを含む 2 件",
    plan({ restore: [archived], move: [makeChat(8)] }),
    "2 件のチャットを「G4」へ移しますか？",
    ['PATCH /api/chats/6 {"archived":false,"group_id":4}', 'PATCH /api/chats/8 {"group_id":4}'],
  ],
];

/** ほかのプロジェクトから移すもの（形は ASKED と同じ。外側の変更は、移す前の before でなく、移したあとの after で行う） */
const MOVED: typeof ASKED = [
  [
    "ほかのプロジェクトの 1 件",
    plan({ foreign: [foreign] }),
    "チャット「チャット20」を「プロジェクト1」へ移しますか？",
    ['POST /api/chats/20/move {"project_id":1,"group_id":4}'],
  ],
  [
    "ほかのプロジェクトのアーカイブ済みの 1 件",
    plan({ foreign: [foreignArchived], restore: [foreignArchived] }),
    "チャット「チャット21」を「プロジェクト1」へ移しますか？",
    ['POST /api/chats/21/move {"project_id":1,"group_id":4,"archived":false}'],
  ],
];

/**
 * 起きたことを順に残す（before・after と、コアに頼んだ変更）。通信だけを差し替え、一覧の読み込みには空で答える。before は、そこで断られたことにする
 * チャットの ID（null ならやめる）、refuse は断るもの（true なら全部・正規表現なら、残す 1 行に合うものだけ）
 */
function record({ answer = true, before = [], refuse = false }: { answer?: boolean; before?: readonly number[] | null; refuse?: boolean | RegExp } = {}) {
  const log: string[] = [];
  loadProjects([makeProject(1), makeProject(2)]);
  // 親から外した・移したあとの後始末が読むもの（右の欄のタブと、いま開いている画面。どちらも、そのチャットは開いていない）
  useTestPanelStore({ surfaces: [defineSurface({ id: "agents", label: "右の欄", accepts: ["subagent", "file"], closeOnEsc: false, whenEmpty: "close" })] });
  vi.stubGlobal("window", { location: { hash: "" } });
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return Promise.resolve(emptyRead(url));
    const line = `${init?.method} ${url} ${String(init?.body)}`;
    log.push(line);
    const refused = refuse instanceof RegExp ? refuse.test(line) : refuse;
    return Promise.resolve(refused ? Response.json({ error: "断る" }, { status: 409 }) : Response.json(makeChat(99)));
  });
  const asked = answerConfirm(answer ? false : null);
  return {
    log,
    titles: () => asked.map((a) => a.title),
    message: () => (asked[0]?.kind === "confirm" ? (asked[0].message ?? "") : ""),
    target: {
      projectId: 1,
      groupId: 4,
      groups: GROUPS,
      before: () => {
        log.push(`before（確かめ ${asked.length} 回のあと）`);
        return Promise.resolve(before && new Set(before));
      },
      after: (moved: readonly Chat[]) => {
        log.push(`after: ${moved.map((c) => c.id).join()}`);
        return Promise.resolve();
      },
    },
  };
}

for (const [name, dropped, title] of [...ASKED, ...MOVED]) {
  test(`dropChatsToGroup: ${name}は、確かめでやめたら、before・after も呼ばずに何も変えない`, async () => {
    const { log, titles, target } = record({ answer: false });
    assert.equal(await dropChatsToGroup(dropped, target), false);
    assert.deepEqual([titles(), log], [[title], []]);
  });
}

for (const [name, dropped, , changes] of ASKED) {
  test(`dropChatsToGroup: ${name}は、確かめのあとの before が null なら、何も変えない`, async () => {
    const { log, target } = record({ before: null });
    assert.equal(await dropChatsToGroup(dropped, target), false);
    assert.deepEqual(log, ["before（確かめ 1 回のあと）"]);
  });

  test(`dropChatsToGroup: ${name}は、確かめて before を呼んだあとで変える`, async () => {
    const { log, target } = record();
    assert.equal(await dropChatsToGroup(dropped, target), true);
    assert.deepEqual(log, ["before（確かめ 1 回のあと）", ...changes]);
  });
}

for (const [name, dropped, , changes] of MOVED) {
  test(`dropChatsToGroup: ${name}は、確かめて移したあとに、移したチャットで after を呼ぶ（移せなければ呼ばない）`, async () => {
    const { log, target } = record();
    assert.equal(await dropChatsToGroup(dropped, target), true);
    assert.deepEqual(log, [...changes, "after: 99"]);
    const refused = record({ refuse: true });
    assert.equal(await dropChatsToGroup(dropped, refused.target), false);
    assert.deepEqual(refused.log, changes);
  });
}

test("dropChatsToGroup: before で断られたものと、それについていくものは変えない（タスクにつなげなかったチャットのグループだけが変わった形を残さない）", async () => {
  await loadKnownChats([child], [archivedChild]);
  const [linked, refused] = [makeChat(8), makeChat(1)];
  const { log, target } = record({ before: [refused.id, archived.id] });
  assert.equal(await dropChatsToGroup(plan({ move: [refused, linked], restore: [archived, archivedChild] }), target), true);
  assert.deepEqual(log.slice(1), ['PATCH /api/chats/8 {"group_id":4}']);
});

test("dropChatsToGroup: グループを移すだけなら聞かずに、before のあとで移す", async () => {
  const { log, titles, target } = record();
  assert.equal(await dropChatsToGroup(plan({ move: [makeChat(8)] }), target), true);
  assert.deepEqual(titles(), []);
  assert.deepEqual(log, ["before（確かめ 0 回のあと）", 'PATCH /api/chats/8 {"group_id":4}']);
});

test("dropChatsToGroup: もう全部がそのグループにあっても、before は呼ぶ（同じグループの列でも、ほかのタスクのレーンならつなぐ）", async () => {
  const { log, target } = record();
  assert.equal(await dropChatsToGroup(plan({}), target), true);
  assert.deepEqual(log, ["before（確かめ 0 回のあと）"]);
});

test("dropChatsToGroup: まとめて扱うと、戻す・外す・グループを移すを、それぞれ 1 回で頼む（途中で断られて、戻っただけのチャットが残らない）", async () => {
  const { log, titles, target } = record();
  assert.equal(await dropChatsToGroup(plan({ restore: [archived], detach: [child], move: [makeChat(8)] }), target), true);
  assert.deepEqual(titles(), ["3 件のチャットを「G4」へ移しますか？"]);
  assert.deepEqual(log.slice(1), [
    'PATCH /api/chats/6 {"archived":false,"group_id":4}',
    'POST /api/chats/2/detach {"parent_chat_id":null,"group_id":4}',
    'PATCH /api/chats/8 {"group_id":4}',
  ]);
});

test("dropChatsToGroup: まとめて扱うと、アーカイブ済みの子チャットは、外すのと戻すのを 1 回で頼む（1 件と数える）。先祖についていくものは、戻すだけでグループは送らない", async () => {
  const { log, titles, message, target } = record();
  const riding = makeChat(7, { parent_chat_id: 8, archived_at: "2026-12-01T00:00:00Z" });
  assert.equal(await dropChatsToGroup(plan({ restore: [archivedChild, riding], detach: [archivedChild], move: [makeChat(8)] }), target), true);
  assert.deepEqual(titles(), ["3 件のチャットを「G4」へ移しますか？"]);
  assert.equal(message(), "アーカイブ済みの 2 件はアーカイブから戻します。子チャットの 1 件は親から外して親のないチャットにします（親の下へは戻せません）。");
  assert.deepEqual(log.slice(1), ['POST /api/chats/3/detach {"parent_chat_id":null,"group_id":4,"archived":false}', 'PATCH /api/chats/7 {"archived":false}', 'PATCH /api/chats/8 {"group_id":4}']);
});

test("dropChatsToGroup: 失敗は、1 件のグループの移動なら投げ、ほかは知らせる（1 件も移せなければ false、一部だけなら true）", async () => {
  const one = record({ refuse: true });
  await assert.rejects(dropChatsToGroup(plan({ move: [makeChat(8)] }), one.target), { message: "断る" });
  assert.deepEqual(one.titles(), []);
  for (const [dropped, title] of [
    [plan({ restore: [archived] }), "アーカイブから戻せませんでした"],
    [plan({ detach: [child] }), "親から外せませんでした"],
    [plan({ foreign: [foreign] }), "チャットを移せませんでした"],
  ] as const) {
    const { titles, target } = record({ refuse: true });
    assert.equal(await dropChatsToGroup(dropped, target), false);
    assert.equal(titles()[1], title);
  }
  const many = plan({ move: [makeChat(8), makeChat(9)] });
  const all = record({ refuse: true });
  assert.equal(await dropChatsToGroup(many, all.target), false);
  assert.deepEqual(all.titles(), ["2 件は移動できませんでした"]);
  const part = record({ refuse: /chats\/9 / });
  assert.equal(await dropChatsToGroup(many, part.target), true);
  assert.deepEqual(part.titles(), ["1 件は移動できませんでした"]);
});

test("dropChatsToGroup: グループなしへ落としたら、戻す・外す・移すだけで、グループには入れない（ほかのグループにあったものは外す）", async () => {
  const mine = makeChat(7, { archived_at: "2026-12-01T00:00:00Z", group_id: 5 });
  for (const [dropped, changes] of [
    [plan({ restore: [mine] }), ['PATCH /api/chats/7 {"archived":false,"group_id":null}']],
    [plan({ detach: [child] }), ['POST /api/chats/2/detach {"parent_chat_id":null,"group_id":null}']],
    [plan({ foreign: [foreign] }), ['POST /api/chats/20/move {"project_id":1}']],
  ] as const) {
    const { log, target } = record();
    assert.equal(await dropChatsToGroup(dropped, { ...target, groupId: null }), true);
    assert.deepEqual(log.filter((line) => !/^(before|after)/.test(line)), changes);
  }
});

test("dropChatsToGroup: ほかのプロジェクトのものは、移す・グループに入れる・戻すを 1 回で頼む。ついていくアーカイブ済みの子は、親を移せたら戻す", async () => {
  const riding = makeChat(22, { project_id: 2, parent_chat_id: 21, archived_at: "2026-12-01T00:00:00Z" });
  await loadKnownChats([foreign], [foreignArchived, riding]);
  const dropped = plan({ foreign: [foreign, foreignArchived], restore: [foreignArchived, riding] });
  const { log, message, target } = record();
  assert.equal(await dropChatsToGroup(dropped, target), true);
  assert.match(message(), /グループ「G4」に入れます。アーカイブ済みの 2 件はアーカイブから戻します。/);
  const moves = ['POST /api/chats/20/move {"project_id":1,"group_id":4}', 'POST /api/chats/21/move {"project_id":1,"group_id":4,"archived":false}'];
  assert.deepEqual(log, [...moves, 'PATCH /api/chats/22 {"archived":false}', "after: 99,99"]);
  // 親を移せなければ、子も戻さない
  const refused = record({ refuse: /chats\/21\/move/ });
  assert.equal(await dropChatsToGroup(dropped, refused.target), true);
  assert.deepEqual([refused.log, refused.titles().slice(1)], [[...moves, "after: 99"], ["1 件は移動できませんでした"]]);
});

test("dropChatsToGroup: 運んでいる間に出ていない（ほかのウィンドウから運んだ）除いたものの知らせは、移したあとに出す。確かめの文に出したら、2 回は出さない", async () => {
  let count = 10;
  /** 除いたものの知らせが、確かめの文に出たか・移したあとに出たか（件数は、前に出した知らせと見分けるために毎回変える） */
  const told = async (dropped: GroupDropPlan<Chat>, { reply = false, noteUnseen = true }: { reply?: boolean | null; noteUnseen?: boolean } = {}) => {
    const note = `作業中の ${++count} 件は移しません`;
    const { target } = record();
    const asked = answerConfirm(reply);
    await dropChatsToGroup(dropped, { ...target, note, noteUnseen });
    return [asked.some((a) => a.kind === "confirm" && a.message?.includes(note)), renderToStaticMarkup(createElement(ToastHost)).includes(`${note}でした`)];
  };
  const both = plan({ restore: [archived], move: [makeChat(8)] });
  assert.deepEqual([await told(both), await told(both, { noteUnseen: false })], [[true, false], [true, false]]);
  // 確かめない・1 件の確かめ・ほかのプロジェクトから移す確かめの文には出ない
  for (const dropped of [plan({ move: [makeChat(8)] }), plan({ restore: [archived] }), plan({ detach: [child] }), plan({ foreign: [foreign] })]) assert.deepEqual(await told(dropped), [false, true]);
  assert.deepEqual(await told(plan({ move: [makeChat(8)] }), { noteUnseen: false }), [false, false]);
  assert.deepEqual(await told(plan({ restore: [archived] }), { reply: null }), [false, false], "やめたら、除いたものも知らせない");
  // 「次からは確かめずに戻す」にした回は、確かめの文に出ている。その次からは確かめないので、移したあとに出す
  assert.deepEqual([await told(both, { reply: true }), await told(both)], [[true, false], [false, true]]);
});

test("archiveDroppedChats: アーカイブとグループの移動は 1 回で頼み、もうアーカイブ済みのものは、確かめのあとにグループだけを移す（やめたら何も変えない）", async () => {
  const dropped = { archive: [makeChat(8)], regroup: [archived] };
  const { log, titles } = record();
  await archiveDroppedChats(dropped, 4);
  assert.deepEqual(titles(), ["チャット「チャット8」をアーカイブしますか？"]);
  assert.deepEqual(log, ['PATCH /api/chats/6 {"group_id":4}', 'PATCH /api/chats/8 {"archived":true,"group_id":4}']);
  const cancelled = record({ answer: false });
  await archiveDroppedChats(dropped, 4);
  assert.deepEqual(cancelled.log, []);
});

test("archiveDroppedChats: アーカイブするものがなければ、聞かずにグループだけを移す。子チャットと、グループの外の「アーカイブ済み」へ落としたものは、グループを変えない", async () => {
  const already = record();
  await archiveDroppedChats({ archive: [], regroup: [archived] }, 5);
  assert.deepEqual([already.titles(), already.log], [[], ['PATCH /api/chats/6 {"group_id":5}']]);
  const { log } = record();
  await archiveDroppedChats({ archive: [child], regroup: [] }, 4);
  await archiveDroppedChats({ archive: [makeChat(8, { group_id: 5 })], regroup: [] });
  assert.deepEqual(log, ['PATCH /api/chats/2 {"archived":true}', 'PATCH /api/chats/8 {"archived":true}']);
});

test("archiveDroppedChats: アーカイブを断られたものはグループも変わらず、一緒に落としたアーカイブ済みのものは移る", async () => {
  const { log, titles } = record({ refuse: /"archived"/ });
  await archiveDroppedChats({ archive: [makeChat(8), makeChat(9)], regroup: [archived] }, 4);
  assert.deepEqual(titles().slice(1), ["2 件はアーカイブできませんでした"]);
  assert.deepEqual(log, ['PATCH /api/chats/6 {"group_id":4}', 'PATCH /api/chats/8 {"archived":true,"group_id":4}', 'PATCH /api/chats/9 {"archived":true,"group_id":4}']);
  const one = record({ refuse: true });
  await archiveDroppedChats({ archive: [makeChat(8)], regroup: [] }, 4);
  assert.deepEqual(one.titles().slice(1), ["アーカイブできませんでした"]);
});

test("dropChatsToGroup: 確かめの文は、移す先が共通なら共通の作業フォルダ、ふつうのプロジェクトなら本体で行うと言う", async () => {
  for (const [kind, words] of [["common", COMMON_WORKDIR_LABEL], [null, "移した先のプロジェクトフォルダ（本体）"]] as const) {
    const { message, target } = record({ answer: false });
    loadProjects([makeProject(1, { kind })]);
    await dropChatsToGroup(plan({ foreign: [foreign] }), target);
    assert.ok(message().startsWith(`これからの作業は、${words}で行います。`), message());
  }
});

test("dropChatsToGroup: 移す先のプロジェクトが一覧になければ、何も聞かずに投げる", async () => {
  const { log, titles, target } = record();
  await assert.rejects(dropChatsToGroup(plan({ foreign: [foreign] }), { ...target, projectId: 7 }), { message: "プロジェクトが見つかりません" });
  assert.deepEqual([log, titles()], [[], []]);
});

test("moveChatsToGroup: アーカイブ済みは戻さずグループだけ移し、もう全部がそのグループにあれば、何も送らずに終わる", async () => {
  const { log, titles } = record();
  assert.equal(await moveChatsToGroup([makeChat(8), archived], 4, GROUPS), true);
  assert.deepEqual(titles(), []);
  assert.deepEqual(log, ['PATCH /api/chats/8 {"group_id":4}', 'PATCH /api/chats/6 {"group_id":4}']);
  const there = record();
  assert.equal(await moveChatsToGroup([makeChat(8, { group_id: 4 })], 4, GROUPS), true);
  assert.deepEqual([there.log, there.titles()], [[], []]);
});

test("アーカイブ済みの子チャットは、グループへ落とすと戻して並べ、まとめての「移動」では、アーカイブ済みのまま移す（確かめの文でも言う）", async () => {
  const dropped = record();
  await dropChatsToGroup(plan({ restore: [archivedChild], detach: [archivedChild] }), dropped.target);
  assert.match(dropped.message(), /^アーカイブから戻し、親のないチャットにして、サイドバーの「G4」に並べます。/);
  const moved = record();
  assert.equal(await moveChatsToGroup([archivedChild], 4, GROUPS), true);
  assert.match(moved.message(), /^親のないチャットにして、「G4」へ移します（アーカイブ済みのままです）。/);
  assert.deepEqual(moved.log, ['POST /api/chats/3/detach {"parent_chat_id":null,"group_id":4}']);
});

test("moveChatsToGroup: 確かめでやめた・1 件も移せなかったら false（選んだまま残せるように。失敗は、1 件でもまとめてでも知らせる）", async () => {
  const cancelled = record({ answer: false });
  assert.equal(await moveChatsToGroup([child, makeChat(8)], 4, GROUPS), false);
  assert.deepEqual([cancelled.titles(), cancelled.log], [["2 件のチャットを「G4」へ移しますか？"], []]);
  const one = record({ refuse: true });
  assert.equal(await moveChatsToGroup([makeChat(8)], 4, GROUPS), false);
  assert.deepEqual(one.titles(), ["グループを移せませんでした"]);
  const all = record({ refuse: true });
  assert.equal(await moveChatsToGroup([makeChat(8), makeChat(9)], 4, GROUPS), false);
  assert.deepEqual(all.titles(), ["2 件は移動できませんでした"]);
  const part = record({ refuse: /chats\/9 / });
  assert.equal(await moveChatsToGroup([makeChat(8), makeChat(9)], 4, GROUPS), true);
  assert.deepEqual(part.titles(), ["1 件は移動できませんでした"]);
});

test("moveChatsToGroup: 作業中で親から外せない子チャットは除き、移したあとに知らせる（全部がそうなら、理由を知らせて移さない）", async () => {
  const running = makeChat(3, { parent_chat_id: 1, status: "running" });
  const toast = "作業中の子チャットの 1 件は移しませんでした";
  const shown = () => renderToStaticMarkup(createElement(ToastHost));
  const cancelled = record({ answer: false });
  assert.equal(await moveChatsToGroup([running, child], 4, GROUPS), false);
  assert.equal(cancelled.titles().length, 1);
  assert.ok(!shown().includes(toast), "確かめでやめたら、除いたものは知らせない");
  const { log, titles } = record();
  assert.equal(await moveChatsToGroup([running], 4, GROUPS), false);
  assert.deepEqual([titles(), log], [["グループへ移せません"], []]);
  assert.equal(await moveChatsToGroup([running, makeChat(8)], 4, GROUPS), true);
  assert.deepEqual(log, ['PATCH /api/chats/8 {"group_id":4}']);
  assert.ok(shown().includes(toast), shown());
});

test("moveChatsToGroup: 済んだものを onSettled に渡す（もうそのグループにあるもの・先祖についていくものも。断られたもの・作業中で除いた子と、それについていくものは渡さない）", async () => {
  const running = makeChat(3, { parent_chat_id: 1, status: "running" });
  const [ridesRunning, rides] = [makeChat(10, { parent_chat_id: 3 }), makeChat(11, { parent_chat_id: 2 })];
  const picked = [makeChat(8), makeChat(9), makeChat(7, { group_id: 4 }), child, rides, running, ridesRunning];
  await loadKnownChats([makeChat(1), ...picked]);
  const settled = async (refuse: boolean | RegExp) => {
    const { log } = record({ refuse });
    let got: number[] | null = null;
    await moveChatsToGroup(picked, 4, GROUPS, { onSettled: (done) => (got = done.map((c) => c.id)) });
    return [log.length, got];
  };
  assert.deepEqual(await settled(false), [3, [8, 9, 7, 2, 11]]);
  assert.deepEqual(await settled(/chats\/(9|2\/detach) /), [3, [8, 7]]);
  // 1 件も移せなければ呼ばない
  assert.deepEqual(await settled(true), [3, null]);
});
