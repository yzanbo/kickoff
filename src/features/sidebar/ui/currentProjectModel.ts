// サイドバーで出すプロジェクトと、保存に書く値の決め方（純粋。useShownProject が出来事ごとに呼ぶ）。
// 正は保存の値（projects の currentProject。すべてのウィンドウで同じ）で、ウィンドウは選んでいるものの写しを持たない。
// 手元に持つのは、並びの元が届くまで当てていない「開いた画面のプロジェクト」だけ（届いたら 1 回だけ当てて捨てる）
import { isMoveTargetProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { firstTargetOf } from "@/features/projects/ui";

/**
 * 出来事: loaded = 並びの元が届いた・listChanged = 出している並びが替わった・savedChanged = 保存の値が替わった（どのウィンドウからでも）・
 * routeChanged = 開いた画面のプロジェクトが替わった（null = プロジェクトのない画面。別ウィンドウはメインのウィンドウの画面の写し）・picked = 利用者が選んだ
 */
export type ShownEvent =
  | { type: "loaded" }
  | { type: "listChanged" }
  | { type: "savedChanged" }
  | { type: "routeChanged"; projectId: number | null }
  | { type: "picked"; projectId: number };

/** 入力: saved = 保存の値（null = ない）・list = 出している並び・loaded = その並びの元が届いたか */
export interface ShownInput {
  saved: number | null;
  list: readonly Project[];
  loaded: boolean;
}

/** 状態: shown = 出しているプロジェクト（null = 並びが空）・pendingRoute = 当てていない開いた画面のプロジェクト（null = ない） */
export interface ShownState {
  shown: number | null;
  pendingRoute: number | null;
}

/** 出来事のあとの状態と、保存に書く値（null = 書かない） */
export interface ShownStep {
  state: ShownState;
  write: number | null;
}

/**
 * そのプロジェクトを選んだら出すもの: 並びにあればそれ、なければ利用者のプロジェクトの先頭（firstTargetOf。なければ共通。
 * 共通が並びの先頭にいても選ばない）、それもなければ並びの先頭（しまったプロジェクトでも）。並びが空なら null
 */
export function shownFor(id: number | null, list: readonly Project[]): number | null {
  if (id !== null && list.some((p) => p.id === id)) return id;
  return firstTargetOf(list) ?? list[0]?.id ?? null;
}

/**
 * 出来事ごとの、出すものと書く値。書くのは、利用者が選んだとき（届く前でも）・開いた画面のプロジェクトが替わり、それを選んだら出すものが
 * いま出しているものと違うとき・出すものが替わったとき（届いた時の最初の出すものと、保存の値がないときも替わったとみなす）で、どれも保存の値と違うときだけ。
 * 並びの元が届くまでは、利用者が選んだとき以外は書かず、開いた画面のプロジェクトは当てていない値として持つ（届く前に選んだ・保存の値が替わったら捨て、
 * 開いた画面がまた替わったら持ち直し、プロジェクトのない画面へ移ったら残す。届くのを待つ間に起きたことを、すぐ届いていたら起きたことと同じ結果にするため）。
 * 自動で選んだ先（並びにない値の代わり）がしまったプロジェクトなら書かない（⌘N の作成先になるため）。
 * 開いた画面のプロジェクトを出せないときは覚えておかず、保存の値に従う（絞りを外しても戻らず、隠れている間に並びの先頭が替わっても移らない）
 */
export function nextShownProject(state: ShownState, event: ShownEvent, { saved, list, loaded }: ShownInput): ShownStep {
  /** 出すもの next を書くか（chosen = 選んだ値。それを出すなら、しまったプロジェクトでも書く） */
  const writeOf = (next: number | null, chosen: number | null): number | null => {
    if (next === null || next === saved) return null;
    if (next === chosen) return next;
    const project = list.find((p) => p.id === next);
    return project && isMoveTargetProject(project) ? next : null;
  };
  /** 出すものが替わったとき（保存の値がないときも）だけ書く */
  const settle = (next: number | null, chosen: number | null, pendingRoute: number | null = null): ShownStep => ({
    state: { shown: next, pendingRoute },
    write: loaded && (next !== state.shown || saved === null) ? writeOf(next, chosen) : null,
  });
  switch (event.type) {
    case "picked": {
      const next = shownFor(event.projectId, list);
      return { state: { shown: next, pendingRoute: null }, write: writeOf(next, event.projectId) };
    }
    case "routeChanged": {
      if (event.projectId === null) return { state, write: null };
      const next = shownFor(event.projectId, list);
      if (!loaded) return { state: { shown: next, pendingRoute: event.projectId }, write: null };
      if (next === state.shown) return { state: { shown: next, pendingRoute: null }, write: null };
      return { state: { shown: next, pendingRoute: null }, write: writeOf(next, event.projectId) };
    }
    case "savedChanged":
      return settle(shownFor(saved, list), saved);
    case "listChanged":
      // 届くまでは、当てていない値を途中の並びで出す（書かない）。当てていない値を持つのは届くまでだけ
      if (!loaded && state.pendingRoute !== null) return settle(shownFor(state.pendingRoute, list), state.pendingRoute, state.pendingRoute);
      return settle(shownFor(saved, list), saved);
    case "loaded": {
      const chosen = state.pendingRoute ?? saved;
      const next = shownFor(chosen, list);
      return { state: { shown: next, pendingRoute: null }, write: writeOf(next, chosen) };
    }
  }
}

/**
 * 描くときの出すもの: 出しているものが並びにあればそれ、なければ出来事を当てたときと同じ決め方の値
 * （出来事は描いた直後に当てるので、並びが替わった直後の 1 回の描画で、並びにない値の代わりに並びの先頭を出さないため）
 */
export const displayedShown = (state: ShownState, { saved, list }: Pick<ShownInput, "saved" | "list">): number | null =>
  state.shown !== null && list.some((p) => p.id === state.shown) ? state.shown : shownFor(state.pendingRoute ?? saved, list);

/** 前に見た入力（listKey = 出している並びの ID の列・route = 開いた画面のプロジェクト） */
export interface ShownSeen {
  saved: number | null;
  listKey: string;
  loaded: boolean;
  route: number | null;
}

/** 出している並びを比べるキー */
export const listKeyOf = (list: readonly Project[]): string => list.map((p) => p.id).join(",");

/** 初めの状態（開いた画面のプロジェクトは、まず当てていない値として持つ） */
export const initialShown = (route: number | null): ShownState => ({ shown: null, pendingRoute: route });

/**
 * 前に見た入力（初めは null）といまの入力から、送る出来事。保存の値 → 開いた画面 → 並び（届いたなら loaded）の順に並べる
 * （届くのを待つ間に起きたことを先に、届いたことを最後に送る）
 */
export function shownEvents(prev: ShownSeen | null, now: ShownSeen): ShownEvent[] {
  if (prev === null) return [{ type: now.loaded ? "loaded" : "listChanged" }];
  const events: ShownEvent[] = [];
  if (prev.saved !== now.saved) events.push({ type: "savedChanged" });
  if (prev.route !== now.route) events.push({ type: "routeChanged", projectId: now.route });
  if (!prev.loaded && now.loaded) events.push({ type: "loaded" });
  else if (prev.listKey !== now.listKey || prev.loaded !== now.loaded) events.push({ type: "listChanged" });
  return events;
}

/**
 * 出来事を順に当てる（書いた値は、次の出来事の保存の値にする）。届いたこと（loaded）と同じ回に起きたほかの出来事は、届く前に起きたものとして当てる。
 * 書くのは最後に書いた値だけ（途中の値を保存に残さない）
 */
export function runShownEvents(state: ShownState, events: readonly ShownEvent[], input: ShownInput): ShownStep {
  const arrived = events.some((e) => e.type === "loaded");
  let saved = input.saved;
  let write: number | null = null;
  let next = state;
  for (const event of events) {
    const loaded = event.type === "loaded" || (!arrived && input.loaded);
    const step = nextShownProject(next, event, { saved, list: input.list, loaded });
    next = step.state;
    if (step.write !== null) saved = write = step.write;
  }
  return { state: next, write };
}
