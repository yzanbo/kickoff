// ToDo 一覧の組み立て操作（一覧の差し替え・持ち越し・手動解決・最終分類）
import type { ChatEventOf } from "./chatEvent";
import type { TodoStatus } from "@shared/ai/todoStatus";
import {
  activeSessionOf,
  liveOf,
  sameInSession,
  sameTodo,
  toPublicTodo,
  unusedOf,
  type CollectorState,
  type InternalTodo,
  type SessionState,
  type TodoGroup,
  type TodoIdentity,
  type TodoItem,
  type TodoList,
} from "./todoListTypes";

/** 未完了のまま、付けた・変えた作業のあと、この回数の作業で触られていなければ「前の作業から残っているもの」にする */
export const STALE_AFTER_RESULTS = 2;

export interface IncomingTodoEntry {
  itemId: string | null;
  content: string;
  status: TodoStatus;
  activeForm?: string;
  description?: string;
}

export function carryFailedTodo(st: CollectorState, item: InternalTodo): void {
  const clean: InternalTodo = { ...item, manual: undefined, status: "failed", aiStatus: "failed" };
  const idx = st.carriedFailed.findIndex((c) => sameTodo(c, clean));
  if (idx >= 0) st.carriedFailed[idx] = clean;
  else st.carriedFailed.push(clean);
}

/** 他セッションや別リストに残る同一の未解決 failed が、切り替え・消去で再持ち越しされないよう印を付ける */
function suppressOtherFailed(st: CollectorState, identity: TodoIdentity, skipLiveOf?: SessionState): void {
  for (const s of [st.anon, ...st.sessions.values()]) {
    const targets = s === skipLiveOf ? unusedOf(s) : [...liveOf(s), ...unusedOf(s)];
    for (const item of targets) {
      if (item.status === "failed" && !item.manual && sameTodo(item, identity)) item.carrySuppressed = true;
    }
  }
}

export function clearCarriedTodo(st: CollectorState, item: TodoIdentity, skipLiveOf?: SessionState): void {
  st.carriedFailed = st.carriedFailed.filter((c) => !sameTodo(c, item));
  suppressOtherFailed(st, item, skipLiveOf);
}

export function syncHold(st: CollectorState, s: SessionState): void {
  if (s.heldTurnStart === null && liveOf(s).some((t) => t.status === "failed" && !t.manual)) {
    s.heldTurnStart = st.turnStart;
    s.heldTurnIndex = st.turnIndex;
  }
}

export function parkActiveSession(st: CollectorState): void {
  const s = activeSessionOf(st);
  for (const item of liveOf(s)) {
    if (item.status === "failed" && !item.manual && !item.carrySuppressed) carryFailedTodo(st, item);
  }
  s.pendingCreate.clear();
  st.activeId = null;
}

export function closeAllTodoSessions(st: CollectorState): void {
  for (const s of [st.anon, ...st.sessions.values()]) {
    for (const item of [...liveOf(s), ...unusedOf(s)]) {
      if (item.status === "failed" && !item.manual) {
        if (!item.carrySuppressed) carryFailedTodo(st, item);
      } else st.closed.push(item);
    }
    s.written = [];
    s.tasks.clear();
    s.pendingCreate.clear();
    s.snapshot = [];
    s.last = null;
    s.heldTurnStart = null;
  }
  st.anon.epoch = st.nextEpoch++;
  st.sessions.clear();
  st.activeId = null;
}

export function applyFullTodoList(
  st: CollectorState,
  s: SessionState,
  kind: "write" | "snapshot",
  eventId: number,
  incoming: IncomingTodoEntry[],
  explanation?: string,
): void {
  const wasRestored = s.restored;
  s.restored = false;
  const isNewTurnList = s.hasPriorList && s.lastListTurnIndex < st.turnIndex;
  const wasStale = s.hasPriorList && Math.max(0, st.results.filter((r) => r > s.lastListEventId).length - 1) >= STALE_AFTER_RESULTS;
  const refreshIncomplete = wasRestored || wasStale;
  if (s.heldTurnStart !== null && s.heldTurnIndex < st.turnIndex) s.heldTurnStart = null;
  const previous = kind === "write" ? [...s.written] : [...s.snapshot];
  const nextList = incoming.map((raw): InternalTodo => {
    const identity: TodoIdentity = { sessionId: s.sessionId, itemId: raw.itemId, content: raw.content };
    const idx = previous.findIndex((p) => sameInSession(p, identity));
    const prev = idx === -1 ? undefined : previous.splice(idx, 1)[0];
    const keepManual = prev?.manual && raw.status === "failed";
    const manual = keepManual ? prev.manual : undefined;
    const status: TodoStatus = manual === "done" ? "completed" : manual === "hidden" ? "failed" : raw.status;
    if (!manual && (raw.status === "completed" || raw.status === "cancelled")) clearCarriedTodo(st, identity, s);
    // 回の最初の一覧で、前の一覧になかったのに最初から済んで現れた項目は前の作業の分として扱う
    const q33 = isNewTurnList && !prev && (status === "completed" || status === "cancelled") && !manual;
    const promptId = q33 ? s.lastListPromptId : (prev?.promptId ?? st.turnStart);
    const keepTouched = prev && prev.status === status && prev.manual === manual && !(refreshIncomplete && (status === "pending" || status === "in_progress"));
    const touchedAt = q33 ? s.lastListEventId : keepTouched ? prev.touchedAt : eventId;
    return {
      key: prev?.key ?? `s${s.epoch}w${st.serial++}`,
      sessionId: s.sessionId,
      itemId: raw.itemId,
      content: raw.content,
      ...(raw.activeForm ? { activeForm: raw.activeForm } : {}),
      ...(raw.description ? { description: raw.description } : {}),
      status,
      aiStatus: raw.status,
      ...(manual ? { manual } : {}),
      promptId,
      touchedAt,
    };
  });
  for (const p of previous) {
    if (p.manual || p.status === "completed" || p.status === "cancelled") st.closed.push(p);
    else if (p.status === "failed" && !p.carrySuppressed) carryFailedTodo(st, p);
  }
  if (kind === "write") s.written = nextList;
  else {
    s.snapshot = nextList;
    s.explanation = explanation;
  }
  s.last = kind;
  s.hasPriorList = true;
  s.lastListTurnIndex = st.turnIndex;
  s.lastListPromptId = st.turnStart;
  s.lastListEventId = eventId;
  syncHold(st, s);
}

/** セッション内の全リスト（written / snapshot / tasks）から条件に合う要素へ操作を適用し、見つかったか返す */
function visitSessionEntries(s: SessionState, fn: (item: InternalTodo, remove: () => void) => void): void {
  for (const list of [s.written, s.snapshot]) {
    for (let i = list.length - 1; i >= 0; i--) fn(list[i], () => list.splice(i, 1));
  }
  for (const [k, item] of [...s.tasks.entries()]) fn(item, () => s.tasks.delete(k));
}

export function applyTodoResolution(st: CollectorState, ev: ChatEventOf<"todo_resolution">): void {
  const { session_id: sessionId, item_id: itemId, content, resolution } = ev.data;
  const target: TodoIdentity = { sessionId, itemId, content };
  const all = [st.anon, ...st.sessions.values()];
  if (resolution === "done" || resolution === "hidden") {
    let updatedInLive = false;
    const nextStatus: TodoStatus = resolution === "done" ? "completed" : "failed";
    for (const s of all) {
      visitSessionEntries(s, (item) => {
        if (item.sessionId === sessionId && sameInSession(item, target)) {
          item.manual = resolution;
          item.status = nextStatus;
          item.touchedAt = ev.id;
          updatedInLive = true;
        } else if (item.status === "failed" && !item.manual && sameTodo(item, target)) {
          item.carrySuppressed = true;
        }
      });
    }
    const matched = st.carriedFailed.find((c) => sameTodo(c, target));
    st.carriedFailed = st.carriedFailed.filter((c) => !sameTodo(c, target));
    if (!updatedInLive) {
      st.closed.push({
        key: matched?.key ?? `s0r${st.serial++}`,
        sessionId: matched?.sessionId ?? sessionId,
        itemId: matched?.itemId ?? itemId,
        content: matched?.content ?? content,
        ...(matched?.description ? { description: matched.description } : {}),
        status: nextStatus,
        aiStatus: "failed",
        manual: resolution,
        promptId: matched?.promptId ?? st.turnStart,
        touchedAt: ev.id,
      });
    }
    return;
  }
  // reverted: いまの作業に表示中ならその場に戻し、すでに履歴・別会話へ移っていれば持ち越しに戻す
  const cur = activeSessionOf(st);
  const curCutoff = cur.heldTurnStart ?? st.turnStart ?? -1;
  let handled = false;
  for (const s of all) {
    visitSessionEntries(s, (item, remove) => {
      if (item.sessionId !== sessionId || !item.manual || !sameInSession(item, target)) return;
      handled = true;
      if (s === cur && !s.restored && (s.heldTurnStart !== null || item.touchedAt > curCutoff)) {
        item.manual = undefined;
        item.status = "failed";
        item.aiStatus = "failed";
        item.touchedAt = ev.id;
        syncHold(st, s);
      } else {
        remove();
        carryFailedTodo(st, { ...item, touchedAt: ev.id });
      }
    });
  }
  if (!handled) {
    let idx = st.closed.findLastIndex((c) => c.manual && c.sessionId === sessionId && sameInSession(c, target));
    if (idx < 0) idx = st.closed.findLastIndex((c) => c.manual && sameTodo(c, target));
    if (idx >= 0) {
      const [item] = st.closed.splice(idx, 1);
      carryFailedTodo(st, { ...item, touchedAt: ev.id });
    }
  }
}

/** 指示ごとにまとめる（新しい指示が先。指示より前のものは最後。まとまりの中は付けた順） */
function groupByPrompt(items: readonly InternalTodo[]): TodoGroup[] {
  const groups = new Map<number | null, TodoItem[]>();
  for (const t of items) groups.set(t.promptId, [...(groups.get(t.promptId) ?? []), toPublicTodo(t)]);
  return [...groups.entries()].map(([promptId, list]) => ({ promptId, items: list })).sort((a, b) => (b.promptId ?? -1) - (a.promptId ?? -1));
}

export function finalizeTodoList(st: CollectorState): TodoList {
  const items: InternalTodo[] = [];
  const stale: InternalTodo[] = [];
  const done: InternalTodo[] = [];
  const endedSince = (at: number) => Math.max(0, st.results.filter((r) => r > at).length - 1);

  const pushClosedItem = (t: InternalTodo) => {
    if (t.manual === "hidden" || t.status === "completed" || t.status === "cancelled") done.push(t);
    else if (t.status === "failed") {
      if (!t.carrySuppressed) carryFailedTodo(st, t);
    } else stale.push(t);
  };

  for (const t of st.closed) pushClosedItem(t);
  const active = activeSessionOf(st);
  for (const s of [st.anon, ...st.sessions.values()]) {
    for (const t of unusedOf(s)) pushClosedItem(t);
    if (s !== active || active.restored) {
      for (const t of liveOf(s)) {
        if (t.manual === "hidden" || t.status === "completed" || t.status === "cancelled") done.push(t);
        else if (t.status !== "failed") stale.push(t);
      }
    }
  }

  if (!active.restored) {
    const holding = active.heldTurnStart !== null;
    const cutoff = holding ? active.heldTurnStart : st.turnStart;
    for (const t of liveOf(active)) {
      if (t.manual === "hidden") done.push(t);
      else if (t.status === "failed") items.push(t);
      else if (t.status === "completed" || t.status === "cancelled") (t.touchedAt > (cutoff ?? -1) ? items : done).push(t);
      else (!holding && endedSince(t.touchedAt) >= STALE_AFTER_RESULTS ? stale : items).push(t);
    }
  }

  const finalCarried = st.carriedFailed.filter((c) => !items.some((i) => sameTodo(i, c)));
  const finalStale = stale.filter((t) => !items.some((i) => sameTodo(i, t)) && !finalCarried.some((c) => sameTodo(c, t)));
  const explanation = !active.restored && active.last === "snapshot" && items.length > 0 ? active.explanation : undefined;

  return {
    items: items.map(toPublicTodo),
    ...(explanation ? { explanation } : {}),
    carriedFailed: finalCarried.map(toPublicTodo),
    stale: finalStale.map(toPublicTodo),
    history: groupByPrompt(done),
  };
}
