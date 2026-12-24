import assert from "node:assert/strict";
import { createElement, type DragEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { dragKind } from "@/foundation/ui/kit/drag/dragKind";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { loadKnownChats } from "@/features/chat/ui/testing";
import { CHAT_DRAG } from "./drag";
import { groupRule, type GroupTargetContext, type GroupTargetPlan } from "./dropRuleModel";
import type { TargetRules } from "./dropTargetModel";
import { useDropReceiver, useTargetProps, type TargetRun } from "./useDropReceiver";

// 落としたイベントから、落とし先の動きかお知らせまでの通し（ブラウザの要素とドラッグのイベントだけを偽物にする）

type Types = { group: { context: GroupTargetContext; plan: GroupTargetPlan } };
const RULES = { group: groupRule } satisfies TargetRules<Types>;
const GROUP: GroupTargetContext = { projectId: 1, groupId: 4, handles: { archived: true, foreign: true, child: false }, draft: false };

const [parent, child, other] = [makeChat(8), makeChat(2, { parent_chat_id: 1 }), makeChat(20, { project_id: 2 })];

class FakeElement {
  constructor(readonly parentElement: FakeElement | null = null) {}
  getBoundingClientRect() {
    return { top: 0, left: 0, width: 10, height: 10 };
  }
}

/** 運んだ物の代わり（どの落とし先も読まない種類） */
const NOTHING_DRAG = dragKind<null>("application/x-kickoff-test-none", { write: () => "", read: () => null });

/**
 * グループの落とし先の中へ、チャット ids を落とす（here はこのウィンドウで運んだか。ほかのウィンドウから運んだものは、いまドラッグしている物がない）。
 * 出したお知らせの見出しと文、落とし先の動きに渡した [除いたものの知らせ, 運んでいる間に出せなかった文] を返す
 */
async function dropOnGroup(ids: readonly number[], { here }: { here: boolean }) {
  vi.stubGlobal("Element", FakeElement);
  await loadKnownChats([parent, child, other]);
  const asked = answerConfirm(false);
  const ran: unknown[] = [];
  const root = new FakeElement();
  const target = new FakeElement(root);
  const run: TargetRun<GroupTargetPlan> = (_plan, note, _dragged, unseen) => ran.push([note, unseen]);
  let onDrop!: (e: DragEvent) => void;
  function Probe() {
    onDrop = useDropReceiver(RULES).rootProps.onDrop;
    useTargetProps<Types>().propsFor("group", 4, GROUP, run).ref(target as unknown as Element);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const data = new Map<string, string>();
  const event = {
    target: new FakeElement(target),
    currentTarget: root,
    clientX: 0,
    clientY: 0,
    dataTransfer: { types: [CHAT_DRAG.type], getData: (type: string) => data.get(type) ?? "", setData: (type: string, value: string) => data.set(type, value) },
    preventDefault: () => {},
    stopPropagation: () => {},
  } as unknown as DragEvent;
  // 始めると中身を入れ、いまドラッグしている物として覚える（テストのあとに残さない）
  CHAT_DRAG.start(event, ids);
  const forget = () => NOTHING_DRAG.start(event, null);
  if (here) onTestFinished(forget);
  else forget();
  onDrop(event);
  return { told: asked.map((a) => [a.title, a.message]), ran };
}

test("useDropReceiver: ほかのウィンドウから運んだチャットを落とせないとき、理由をお知らせのダイアログで出す（このウィンドウで運んだものは、運んでいる間に出ているので出さない）", async () => {
  for (const [ids, reason] of [
    [[parent.id, other.id], "違うプロジェクトのチャットが混ざっています"],
    [[child.id], "子チャットはここへは移せません"],
  ] as const) {
    assert.deepEqual(await dropOnGroup(ids, { here: false }), { told: [["グループへ移せません", reason]], ran: [] });
    assert.deepEqual(await dropOnGroup(ids, { here: true }), { told: [], ran: [] });
  }
});

test("useDropReceiver: 除いたものの知らせは、ほかのウィンドウから運んだときだけ、運んでいる間に出せなかった文として動きに渡す", async () => {
  const note = "子チャットの 1 件は移しません";
  assert.deepEqual(await dropOnGroup([parent.id, child.id], { here: false }), { told: [], ran: [[note, { text: note, tone: "note" }]] });
  assert.deepEqual(await dropOnGroup([parent.id, child.id], { here: true }), { told: [], ran: [[note, null]] });
  assert.deepEqual(await dropOnGroup([parent.id], { here: false }), { told: [], ran: [[null, null]] });
});
