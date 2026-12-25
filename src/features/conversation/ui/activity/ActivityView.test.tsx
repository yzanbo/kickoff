import type { ReactNode } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { eventSequence, makeSubagent } from "@shared/chat/testing";
import { ActivityNavContext, SubagentNavContext, type ActivityNav, type SubagentNav } from "@/features/chat/ui";
import { SubagentsContext, subagentTree, type SubagentsView } from "@/features/subagents/ui";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { ActivityView } from "./ActivityView";
import { createActivityNav } from "./createActivityNav";

// 2026-11-01 00:00:00 から sec 秒後の時刻
const at = (sec: number) => new Date(Date.UTC(2026, 10, 1, 0, 0, sec)).toISOString();

function Screen({ activity, subagents, children }: { activity: ActivityNav; subagents: SubagentsView; children: ReactNode }) {
  return (
    <ActivityNavContext.Provider value={activity}>
      <SubagentNavContext.Provider value={{ canOpenSide: false } as SubagentNav}>
        <SubagentsContext.Provider value={subagents}>{children}</SubagentsContext.Provider>
      </SubagentNavContext.Provider>
    </ActivityNavContext.Provider>
  );
}

// 動きを描く。強調の行へ移ったかは scrollIntoView で数える
async function setup() {
  onTestFinished(swapContributions([]));
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  const moved = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  onTestFinished(() => moved.mockRestore());
  const ev = eventSequence();
  const events = [
    ev("tool_use", { id: "a1", name: "Agent", input: { description: "調査" } }, { created_at: at(0) }),
    ev("text", { text: "読みます", parent: "a1" }, { created_at: at(1) }),
    ev("text", { text: "待っています" }, { created_at: at(2) }),
  ];
  const activity = createActivityNav({ beforeShow: () => {}, revealInConversation: () => {} });
  let view = { chatId: 1, busy: true, loaded: events, hasEarlier: false, tree: subagentTree([makeSubagent("a1")]), hues: new Map() } as unknown as SubagentsView;
  const m = await mount(() => (
    <Screen activity={activity} subagents={view}>
      <ActivityView rel={(s) => s} />
    </Screen>
  ));
  const list = m.host.querySelector<HTMLElement>(".activity")!;
  const scrollTo = (top: number) =>
    run(() => {
      list.scrollTop = top;
      list.dispatchEvent(new Event("scroll"));
    });
  const addRow = (sec: number) => {
    view = { ...view, loaded: [...view.loaded, ev("text", { text: `続き ${sec}` }, { created_at: at(sec) })] };
    return m.draw();
  };
  return { m, activity, list, scrollTo, addRow, moves: () => moved.mock.calls.length };
}

test("途中まで下げて読んでいる間は、裏に回して戻しても・新しい行が来ても動かさない。一番上にいれば新しい行に付いていく", async () => {
  const t = await setup();
  await t.scrollTo(300);
  await t.m.toBack();
  await t.m.toFront();
  expect(t.list.scrollTop).toBe(300);
  await t.addRow(3);
  expect(t.list.scrollTop).toBe(300);
  await t.scrollTo(10);
  await t.addRow(4);
  expect(t.list.scrollTop).toBe(0);
});

test("絞り込みを変えたら、下げていても一番上から見せる", async () => {
  const t = await setup();
  await t.scrollTo(300);
  await run(() => t.activity.filter.set({ kind: "main" }));
  expect(t.list.scrollTop).toBe(0);
});

test("強調の行へ移ったあとに読み進めたら、裏に回して戻しても、強調の行へ戻さない。押し直せばまた移る", async () => {
  const t = await setup();
  await run(() => t.activity.focus("a1"));
  await vi.waitFor(() => expect(t.moves()).toBe(1));
  await t.scrollTo(300);
  await t.m.toBack();
  await t.m.toFront();
  await run(() => {});
  expect({ moves: t.moves(), top: t.list.scrollTop }).toEqual({ moves: 1, top: 300 });
  await run(() => t.activity.focus("a1"));
  await vi.waitFor(() => expect(t.moves()).toBe(2));
});
