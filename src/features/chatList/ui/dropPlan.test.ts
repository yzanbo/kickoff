import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { CHILD_CHAT_LINK_NOTE, CHILD_CHAT_UNLINK_NOTE, FILE_CHAT_NOTE, type ChatTask, type TaskLink } from "@shared/chat/chatTask";
import { acceptsDraftDrop, CHILD_TO_PROJECT_REASON, groupPlanSize, MIXED_PROJECTS_REASON, planArchiveDrop, planGroupDrop, planProjectMove, planRestoreDrop, planTaskDrop, skipBusy, type DropLookup } from "./dropPlan";

// プロジェクト 1: 1（グループ 4）─ 2（子）─ 3（孫）、5（作業中）、6（アーカイブ済み・グループ 4）─ 10（まだアーカイブしていない子）、7（作業中の子。親は 1）、8（子が作業中）─ 9（作業中の子）
// 子だけを先にしまったもの: 11（親は 1）、12（親は 6）、13（親は、作業中の子の 7）
// プロジェクト 2: 20・21。プロジェクト 3 はアーカイブした（チャットを移せない先）
const chats: Chat[] = [
  makeChat(1, { group_id: 4 }),
  makeChat(2, { parent_chat_id: 1 }),
  makeChat(3, { parent_chat_id: 2 }),
  makeChat(5, { status: "running" }),
  makeChat(6, { archived_at: "2026-12-01T00:00:00Z", group_id: 4 }),
  makeChat(7, { parent_chat_id: 1, status: "running" }),
  makeChat(8),
  makeChat(9, { parent_chat_id: 8, status: "running" }),
  makeChat(10, { parent_chat_id: 6 }),
  makeChat(11, { parent_chat_id: 1, archived_at: "2026-12-01T00:00:00Z" }),
  makeChat(12, { parent_chat_id: 6, archived_at: "2026-12-01T00:00:00Z" }),
  makeChat(13, { parent_chat_id: 7, archived_at: "2026-12-01T00:00:00Z" }),
  makeChat(20, { project_id: 2 }),
  makeChat(21, { project_id: 2, status: "running" }),
];
const byId = (id: number) => chats.find((c) => c.id === id)!;
const pick = (...ids: number[]) => ids.map(byId);
const lookup: DropLookup<Chat> = {
  parentOf: (id) => byId(id).parent_chat_id,
  // 自分か子孫が作業中（8 は子の 9 が作業中）
  busyReason: (c, action) => (c.status === "running" ? `作業中のチャットは${action}できません` : c.id === 8 ? `作業中の子チャットがあるので${action}できません` : null),
  detachReason: (c) => (c.status === "running" ? "作業中の子チャットは親から外せません" : null),
  projectRefusal: (projectId) => (projectId === 3 ? "アーカイブしたプロジェクト「古い」へは、チャットを移せません" : null),
};
const ids = (list: readonly { id: number }[]) => list.map((c) => c.id);
const okPlan = <P>(v: { kind: string; plan?: P }): P => {
  assert.equal(v.kind, "ok");
  return v.plan!;
};

test("planProjectMove: ほかのプロジェクトのチャットを移す。作業中（子孫も）と子チャットだけのものは除いて知らせ、先祖と一緒の子は除く（先祖についていく）", () => {
  assert.deepEqual(planProjectMove(pick(1, 2, 3, 5, 8), 2, lookup), { kind: "ok", plan: pick(1), note: "作業中の 2 件は移しません" });
  assert.deepEqual(planProjectMove(pick(1, 7), 2, lookup), { kind: "ok", plan: pick(1), note: null });
  assert.deepEqual(planProjectMove(pick(6, 2), 2, lookup), { kind: "ok", plan: pick(6), note: "子チャットの 1 件は移しません" });
});

test("planProjectMove: 全部を除くなら落とせない（1 件ならその理由）。プロジェクトが混ざれば落とせず、同じプロジェクトは受けない", () => {
  assert.deepEqual(planProjectMove(pick(5), 2, lookup), { kind: "blocked", reason: "作業中のチャットは移動できません" });
  assert.deepEqual(planProjectMove(pick(2), 2, lookup), { kind: "blocked", reason: CHILD_TO_PROJECT_REASON });
  assert.deepEqual(planProjectMove(pick(5, 8, 2), 2, lookup), { kind: "blocked", reason: "作業中の 2 件・子チャットの 1 件は移せません" });
  assert.deepEqual(planProjectMove(pick(1, 20), 3, lookup), { kind: "blocked", reason: MIXED_PROJECTS_REASON });
  assert.deepEqual(planProjectMove(pick(20, 21), 2, lookup), { kind: "ignore" });
  assert.deepEqual(planProjectMove([], 2, lookup), { kind: "ignore" });
});

test("planArchiveDrop: アーカイブしていないものをアーカイブし（作業中は除く）、もうアーカイブ済みのものはグループが違えば移すだけ", () => {
  assert.deepEqual(planArchiveDrop(pick(1, 5, 6), { projectId: 1 }, lookup), { kind: "ok", plan: { archive: pick(1), regroup: [] }, note: "作業中の 1 件はアーカイブしません" });
  // まとまりの中の「アーカイブ済み」（グループなし）: 6 はグループだけ移す・子は先祖と一緒にしまう
  const plan = okPlan(planArchiveDrop(pick(1, 2, 6), { projectId: 1, groupId: null }, lookup));
  assert.deepEqual({ archive: ids(plan.archive), regroup: ids(plan.regroup) }, { archive: [1], regroup: [6] });
  assert.deepEqual(okPlan(planArchiveDrop(pick(7, 2), { projectId: 1, groupId: null }, lookup)).archive, pick(2));
  // アーカイブ済みの親と一緒に運んだ、まだアーカイブしていない子は、親と一緒にはしまわれないのでアーカイブする
  assert.deepEqual(okPlan(planArchiveDrop(pick(6, 10), { projectId: 1, groupId: 4 }, lookup)), { archive: pick(10), regroup: [] });
});

test("planArchiveDrop: 扱うものがなければ受けず、作業中だけなら落とせない。ほかのプロジェクトは外へ渡し、混ざれば落とせない", () => {
  assert.deepEqual(planArchiveDrop(pick(6), { projectId: 1 }, lookup), { kind: "ignore" });
  assert.deepEqual(planArchiveDrop(pick(6), { projectId: 1, groupId: 4 }, lookup), { kind: "ignore" });
  assert.deepEqual(planArchiveDrop(pick(5, 6), { projectId: 1 }, lookup), { kind: "blocked", reason: "作業中のチャットはアーカイブできません" });
  assert.deepEqual(planArchiveDrop(pick(5, 8), { projectId: 1 }, lookup), { kind: "blocked", reason: "作業中の 2 件はアーカイブできません" });
  assert.deepEqual(planArchiveDrop(pick(20), { projectId: 1 }, lookup), { kind: "pass" });
  assert.deepEqual(planArchiveDrop(pick(1, 20), { projectId: 1 }, lookup), { kind: "blocked", reason: MIXED_PROJECTS_REASON });
});

test("planRestoreDrop: アーカイブ済みのものだけを戻す（なければ受けない）", () => {
  assert.deepEqual(planRestoreDrop(pick(1, 6), 1), { kind: "ok", plan: pick(6), note: null });
  // 先祖と一緒に選んだ子も送る（子だけを先にしまっていたら、親を戻しても戻らない）
  assert.deepEqual(planRestoreDrop(pick(6, 12, 11, 10), 1), { kind: "ok", plan: pick(6, 12, 11), note: null });
  assert.deepEqual(planRestoreDrop(pick(1), 1), { kind: "ignore" });
  assert.deepEqual(planRestoreDrop(pick(20), 1), { kind: "pass" });
  assert.deepEqual(planRestoreDrop(pick(6, 20), 1), { kind: "blocked", reason: MIXED_PROJECTS_REASON });
});

const all = { archived: true, foreign: true, child: true };

test("planGroupDrop: グループを移す・アーカイブ済みは戻す・子だけの子チャットは親から外す（作業中でも移す。作業中の子は外せないので除く）", () => {
  const v = planGroupDrop(pick(8, 5, 6, 3, 7), { projectId: 1, groupId: 9, handles: all }, lookup);
  const plan = okPlan(v);
  assert.deepEqual({ move: ids(plan.move), restore: ids(plan.restore), detach: ids(plan.detach), foreign: ids(plan.foreign) }, { move: [8, 5], restore: [6], detach: [3], foreign: [] });
  assert.equal(v.kind === "ok" && v.note, "作業中の子チャットの 1 件は移しません");
  // 親も選んでいれば、子は外さず親と一緒に動く。もうそのグループにあるものは何もしない
  assert.deepEqual(okPlan(planGroupDrop(pick(1, 2, 3), { projectId: 1, groupId: 4, handles: all }, lookup)), { move: [], restore: [], detach: [], foreign: [] });
  // アーカイブ済みを受けない落とし先では、グループだけ移す
  assert.deepEqual(ids(okPlan(planGroupDrop(pick(6), { projectId: 1, groupId: null, handles: { ...all, archived: false } }, lookup)).move), [6]);
});

/** グループ groupId へ落としたときの計画（何もしないものも ok）を、ID で */
const groupIds = (dragged: readonly Chat[], groupId: number | null, handles = all) => {
  const { move, restore, detach } = okPlan(planGroupDrop(dragged, { projectId: 1, groupId, handles }, lookup));
  return { move: ids(move), restore: ids(restore), detach: ids(detach) };
};

test("planGroupDrop: アーカイブ済みの子チャットは、親から外すのと一緒に戻す（1 件と数える）。アーカイブ済みを受けない落とし先では、外すだけ", () => {
  assert.deepEqual(groupIds(pick(11), 9), { move: [], restore: [11], detach: [11] });
  assert.equal(groupPlanSize(okPlan(planGroupDrop(pick(11, 6, 5), { projectId: 1, groupId: 9, handles: all }, lookup))), 3);
  assert.deepEqual(groupIds(pick(11), 9, { ...all, archived: false }), { move: [], restore: [], detach: [11] });
  assert.deepEqual(planGroupDrop(pick(11), { projectId: 1, groupId: 9, handles: { ...all, child: false } }, lookup), { kind: "pass" });
});

test("planGroupDrop: 先祖と一緒に運んだアーカイブ済みの子も戻す（planRestoreDrop と同じ。外しはしない）。除いた子チャットについていくものは戻さない", () => {
  assert.deepEqual(groupIds(pick(1, 11), 9), { move: [1], restore: [11], detach: [] });
  assert.deepEqual(groupIds(pick(1, 11), 4), { move: [], restore: [11], detach: [] });
  assert.deepEqual(groupIds(pick(6, 12, 10), 9), { move: [], restore: [6, 12], detach: [] });
  assert.deepEqual(groupIds(pick(1, 11), 9, { ...all, child: false }), { move: [1], restore: [11], detach: [] });
  assert.deepEqual(groupIds(pick(1, 11), 9, { ...all, archived: false }), { move: [1], restore: [], detach: [] });
  assert.deepEqual(groupIds(pick(5, 7, 13), 9), { move: [5], restore: [], detach: [] });
  assert.equal(planGroupDrop(pick(7, 13), { projectId: 1, groupId: 9, handles: all }, lookup).kind, "blocked");
  assert.deepEqual(groupIds(pick(5, 11), 9, { ...all, child: false }), { move: [5], restore: [], detach: [] });
});

test("planGroupDrop: 作業中の子だけなら落とせない。子を受けない落とし先は、子だけなら外へ渡し、混ざれば除く", () => {
  assert.deepEqual(planGroupDrop(pick(7), { projectId: 1, groupId: 4, handles: all }, lookup), { kind: "blocked", reason: "作業中の子チャットは親から外せません" });
  const noChild = { ...all, child: false };
  assert.deepEqual(planGroupDrop(pick(2), { projectId: 1, groupId: 4, handles: noChild }, lookup), { kind: "pass" });
  const v = planGroupDrop(pick(5, 2), { projectId: 1, groupId: 4, handles: noChild }, lookup);
  assert.equal(v.kind === "ok" && v.note, "子チャットの 1 件は移しません");
});

test("planGroupDrop: ほかのプロジェクトのチャットは planProjectMove と同じく除いて移す（受けない落とし先は外へ渡す）。プロジェクトが混ざれば落とせない", () => {
  assert.deepEqual(planGroupDrop(pick(20, 21), { projectId: 1, groupId: 4, handles: all }, lookup), {
    kind: "ok",
    plan: { move: [], restore: [], detach: [], foreign: pick(20) },
    note: "作業中の 1 件は移しません",
  });
  assert.deepEqual(planGroupDrop(pick(21), { projectId: 1, groupId: 4, handles: all }, lookup), { kind: "blocked", reason: "作業中のチャットは移動できません" });
  assert.deepEqual(planGroupDrop(pick(20), { projectId: 1, groupId: 4, handles: { ...all, foreign: false } }, lookup), { kind: "pass" });
  assert.deepEqual(planGroupDrop(pick(1, 20), { projectId: 1, groupId: 4, handles: all }, lookup), { kind: "blocked", reason: MIXED_PROJECTS_REASON });
  // 知らないチャットしかない（ほかのウィンドウから運んだ）ときは、落とせるが何もしない
  assert.deepEqual(planGroupDrop([], { projectId: 1, groupId: 4, handles: all }, lookup), { kind: "ok", plan: { move: [], restore: [], detach: [], foreign: [] }, note: null });
});

test("planGroupDrop: ほかのプロジェクトのアーカイブ済みも、同じプロジェクトのものと同じく、移して戻す（ついていく子も。移さないものについていくもの・受けない落とし先では戻さない）", () => {
  const drop = (dragged: readonly Chat[], handles = all) => {
    const { foreign, restore } = okPlan(planGroupDrop(dragged, { projectId: 2, groupId: 9, handles }, lookup));
    return { foreign: ids(foreign), restore: ids(restore) };
  };
  assert.deepEqual(drop(pick(6, 12, 10, 1, 11, 5)), { foreign: [6, 1], restore: [6, 12, 11] });
  assert.deepEqual(drop(pick(6, 11)), { foreign: [6], restore: [6] });
  assert.deepEqual(drop(pick(6, 12), { ...all, archived: false }), { foreign: [6], restore: [] });
});

test("planProjectMove・planGroupDrop: 移せない先（アーカイブしたプロジェクト）へは、作業中かを見るより前にその理由で落とせない。そのプロジェクトのチャットは今のまま受けない", () => {
  const refused = { kind: "blocked", reason: "アーカイブしたプロジェクト「古い」へは、チャットを移せません" };
  assert.deepEqual(planProjectMove(pick(1, 8), 3, lookup), refused);
  assert.deepEqual(planProjectMove(pick(5), 3, lookup), refused);
  assert.deepEqual(planGroupDrop(pick(20), { projectId: 3, groupId: null, handles: all }, lookup), refused);
  assert.deepEqual(planProjectMove([makeChat(30, { project_id: 3 })], 3, lookup), { kind: "ignore" });
});

test("acceptsDraftDrop: 下書きは同じプロジェクトのものだけ（プロジェクトが分からない間は受け、落としたときに確かめる）", () => {
  assert.equal(acceptsDraftDrop(1, 1), true);
  assert.equal(acceptsDraftDrop(2, 1), false);
  assert.equal(acceptsDraftDrop(undefined, 1), true);
});

test("skipBusy: 作業中のものを除いて知らせ、全部がそうなら落とせない（1 件ならその理由）", () => {
  const reason = (c: Chat) => lookup.detachReason(c);
  assert.deepEqual(skipBusy(pick(3, 7), reason), { kind: "ok", plan: pick(3), note: "作業中の 1 件は移しません" });
  assert.deepEqual(skipBusy(pick(7), reason), { kind: "blocked", reason: "作業中の子チャットは親から外せません" });
  assert.deepEqual(skipBusy(pick(7, 9), reason), { kind: "blocked", reason: "作業中の 2 件は移せません" });
  assert.deepEqual(skipBusy(pick(2, 3), reason), { kind: "ok", plan: pick(2, 3), note: null });
});

/** チャットをタスク number に link のつながり方でつないだことにする */
const inTask = (chat: Chat, number: number, link: TaskLink = "direct"): Chat => ({ ...chat, task: { number, name: `t${number}`, state: "implementing", state_changed_at: "2026-12-01T00:00:00Z", link } satisfies ChatTask });

test("planTaskDrop: つなぐ。もうつながっているものは何もせず、ほかのタスクのものはつなぎ替え（数える）、アーカイブ済みは除いて知らせる。作業中もつなぐ", () => {
  const plan = okPlan(planTaskDrop([inTask(byId(5), 70), inTask(byId(8), 63), byId(1)], { projectId: 1, task: { number: 63 } }, lookup));
  // 8 はもう 63 につながっている。作業中の 5 はつなぎ替える
  assert.deepEqual(ids(plan.link), [5, 1]);
  assert.equal(plan.relink, 1);
  assert.deepEqual(plan.unlink, []);
  assert.deepEqual(planTaskDrop([byId(6), byId(8)], { projectId: 1, task: { number: 63 } }, lookup), { kind: "ok", plan: { link: pick(8), relink: 0, unlink: [] }, note: "アーカイブ済みの 1 件はつなぎません" });
  assert.deepEqual(planTaskDrop([byId(6)], { projectId: 1, task: { number: 63 } }, lookup), { kind: "blocked", reason: "アーカイブ済みのチャットはタスクにつなげません" });
  // 全部がもうつながっているなら、落とせるが何もしない
  assert.deepEqual(planTaskDrop([inTask(byId(5), 63)], { projectId: 1, task: { number: 63 } }, lookup), { kind: "ok", plan: { link: [], relink: 0, unlink: [] }, note: null });
});

test("planTaskDrop: アーカイブ済みを、もう入っているまとまりへ落としただけなら外側（アーカイブから戻す所）へ渡す", () => {
  const archived = inTask(byId(6), 63);
  assert.deepEqual(planTaskDrop([archived, inTask(byId(5), 63)], { projectId: 1, task: { number: 63 } }, lookup), { kind: "pass" });
  assert.deepEqual(planTaskDrop([byId(6)], { projectId: 1, task: null }, lookup), { kind: "pass" });
  // ほかのタスクのまとまりへは、つながず落とせない（戻すだけにしない）
  assert.deepEqual(planTaskDrop([archived], { projectId: 1, task: { number: 70 } }, lookup).kind, "blocked");
});

test("planTaskDrop: タスクなしへ落とすと外す。つながっていないものは何もせず、ファイルのチャットは外せないので除く（アーカイブ済みは外す。親と一緒の子は親と外れる）", () => {
  const archived = inTask(byId(6), 63);
  const plan = okPlan(planTaskDrop([inTask(byId(2), 63, "inherited"), byId(8), inTask(byId(1), 63), archived], { projectId: 1, task: null }, lookup));
  assert.deepEqual(ids(plan.unlink), [1, 6]);
  assert.deepEqual(plan.link, []);
  const file = inTask(byId(5), 63, "file");
  assert.deepEqual(planTaskDrop([file], { projectId: 1, task: null }, lookup), { kind: "blocked", reason: FILE_CHAT_NOTE });
  assert.deepEqual(planTaskDrop([file, archived], { projectId: 1, task: null }, lookup), { kind: "ok", plan: { link: [], relink: 0, unlink: [archived] }, note: "ファイルのチャットの 1 件は外しません" });
});

test("planTaskDrop: 子チャットは親と同じタスクになる。先祖と一緒なら除き、子チャットだけはつなぐ・外すを断って知らせる（もうそのまとまりにあれば何もしない）", () => {
  const to63 = { projectId: 1, task: { number: 63 } };
  const none = { link: [], relink: 0, unlink: [] };
  // 先祖（1）と一緒の子・孫（2・3・7）は、先祖をつなげば同じタスクになるので除く
  assert.deepEqual(planTaskDrop(pick(2, 1, 3, 7), to63, lookup), { kind: "ok", plan: { link: pick(1), relink: 0, unlink: [] }, note: null });
  assert.deepEqual(planTaskDrop(pick(2), to63, lookup), { kind: "blocked", reason: CHILD_CHAT_LINK_NOTE });
  assert.deepEqual(planTaskDrop([inTask(byId(2), 70, "inherited")], { projectId: 1, task: null }, lookup), { kind: "blocked", reason: CHILD_CHAT_UNLINK_NOTE });
  assert.deepEqual(planTaskDrop(pick(2, 9), to63, lookup), { kind: "blocked", reason: "子チャットの 2 件はつなげません" });
  // 親のないチャットと一緒なら、子チャットを除いて知らせる
  assert.deepEqual(planTaskDrop(pick(9, 5), to63, lookup), { kind: "ok", plan: { link: pick(5), relink: 0, unlink: [] }, note: "子チャットの 1 件はつなぎません" });
  // もうそのまとまりにある子チャットは何もしない
  assert.deepEqual(planTaskDrop([inTask(byId(2), 63, "inherited")], to63, lookup), { kind: "ok", plan: none, note: null });
  assert.deepEqual(planTaskDrop(pick(2), { projectId: 1, task: null }, lookup), { kind: "ok", plan: none, note: null });
});

test("planTaskDrop: ほかのプロジェクトのチャットは外側へ渡し、プロジェクトが混ざれば落とせない", () => {
  assert.deepEqual(planTaskDrop(pick(20), { projectId: 1, task: { number: 63 } }, lookup), { kind: "pass" });
  assert.deepEqual(planTaskDrop(pick(1, 20), { projectId: 1, task: null }, lookup), { kind: "blocked", reason: MIXED_PROJECTS_REASON });
  assert.deepEqual(planTaskDrop([], { projectId: 1, task: null }, lookup), { kind: "ignore" });
});
