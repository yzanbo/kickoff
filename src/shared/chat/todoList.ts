// チャットの ToDo（Claude Code のツール呼び出しと、ほかの AI の todo_snapshot、手で付けた印 todo_resolution から組み立てる）
import type { ChatEvent } from "./chatEvent";
import { todoStatusOf } from "@shared/ai/todoStatus";
import {
  activeSessionOf,
  liveOf,
  makeSession,
  type CollectorState,
  type InternalTodo,
  type TodoGroup,
  type TodoItem,
  type TodoList,
} from "./todoListTypes";
import {
  applyFullTodoList,
  applyTodoResolution,
  clearCarriedTodo,
  closeAllTodoSessions,
  finalizeTodoList,
  parkActiveSession,
  STALE_AFTER_RESULTS,
  syncHold,
} from "./todoListOps";

export { STALE_AFTER_RESULTS, type TodoGroup, type TodoItem, type TodoList };

/** チャットの記録全体から ToDo の一覧（いまの作業・持ち越し・残っているもの・これまでの ToDo）を組み立てる */
export function collectTodoList(events: readonly ChatEvent[]): TodoList {
  const st: CollectorState = {
    sessions: new Map(),
    anon: makeSession(null, 0),
    activeId: null,
    nextEpoch: 1,
    serial: 0,
    turnStart: null,
    turnIndex: 0,
    turnEnded: true,
    results: [],
    closed: [],
    carriedFailed: [],
  };

  for (const e of events) {
    if (e.type === "user") {
      if (st.turnEnded) {
        const cur = activeSessionOf(st);
        if (cur.heldTurnStart !== null && !liveOf(cur).some((t) => t.status === "failed" && !t.manual)) cur.heldTurnStart = null;
        st.turnStart = e.id;
        st.turnIndex++;
      }
      st.turnEnded = false;
      continue;
    }
    if (e.type === "result") {
      st.turnEnded = true;
      st.results.push(e.id);
      continue;
    }
    if (e.type === "context_cleared") {
      closeAllTodoSessions(st);
      continue;
    }
    if (e.type === "provider_switched") {
      parkActiveSession(st);
      continue;
    }
    if (e.type === "init") {
      const sid = e.data.session_id;
      if (st.activeId === sid) continue;
      parkActiveSession(st);
      const existing = st.sessions.get(sid);
      if (existing) {
        existing.restored = true;
        existing.heldTurnStart = null;
      } else {
        st.sessions.set(sid, makeSession(sid, st.nextEpoch++));
      }
      st.activeId = sid;
      continue;
    }
    if (e.type === "todo_snapshot") {
      const sid = e.data.session_id;
      let target = st.sessions.get(sid);
      if (!target) {
        target = makeSession(sid, st.nextEpoch++);
        st.sessions.set(sid, target);
      }
      if (st.activeId !== sid) {
        parkActiveSession(st);
        st.activeId = sid;
      }
      applyFullTodoList(
        st,
        target,
        "snapshot",
        e.id,
        e.data.items.map((item) => ({ itemId: item.id, content: item.content, status: item.status, ...(item.description ? { description: item.description } : {}) })),
        e.data.explanation,
      );
      continue;
    }
    if (e.type === "todo_resolution") {
      applyTodoResolution(st, e);
      continue;
    }
    if (e.type === "tool_result") {
      const s = activeSessionOf(st);
      if (e.data.parent || !s.pendingCreate.has(e.data.tool_use_id)) continue;
      const created = s.pendingCreate.get(e.data.tool_use_id)!;
      s.pendingCreate.delete(e.data.tool_use_id);
      const id = /Task #(\w+)/.exec(e.data.content)?.[1];
      if (!e.data.is_error && id) {
        s.restored = false;
        s.tasks.set(id, { key: `s${s.epoch}t${id}`, sessionId: s.sessionId, itemId: id, ...created, status: "pending", aiStatus: "pending", promptId: st.turnStart, touchedAt: e.id });
        s.last = "task";
        s.hasPriorList = true;
        s.lastListTurnIndex = st.turnIndex;
        s.lastListPromptId = st.turnStart;
        s.lastListEventId = e.id;
      }
      continue;
    }
    if (e.type !== "tool_use" || e.data.parent) continue;
    const s = activeSessionOf(st);
    const { name } = e.data;
    const input = (e.data.input ?? {}) as Record<string, unknown>;
    if (name === "TodoWrite") {
      const raw = Array.isArray(input.todos) ? (input.todos as Record<string, unknown>[]) : [];
      applyFullTodoList(
        st,
        s,
        "write",
        e.id,
        raw.map((t) => ({
          itemId: null,
          content: String(t.content ?? ""),
          status: todoStatusOf(t.status),
          ...(typeof t.activeForm === "string" ? { activeForm: t.activeForm } : {}),
        })),
      );
    } else if (name === "TaskCreate") {
      s.restored = false;
      if (s.heldTurnStart !== null && s.heldTurnIndex < st.turnIndex) s.heldTurnStart = null;
      const desc = typeof input.description === "string" && input.description.trim() ? input.description.trim() : undefined;
      s.pendingCreate.set(e.data.id, {
        content: String(input.subject ?? input.description ?? ""),
        ...(typeof input.activeForm === "string" ? { activeForm: input.activeForm } : {}),
        ...(desc ? { description: desc } : {}),
      });
    } else if (name === "TaskUpdate") {
      const id = String(input.taskId ?? "");
      const task = s.tasks.get(id);
      if (!task) continue;
      s.restored = false;
      if (input.status === "deleted") s.tasks.delete(id);
      else {
        const nextStatus = input.status ? todoStatusOf(input.status) : task.status;
        const nextDesc = typeof input.description === "string" && input.description.trim() ? input.description.trim() : task.description;
        const updated: InternalTodo = {
          ...task,
          ...(typeof input.subject === "string" ? { content: input.subject } : {}),
          ...(typeof input.activeForm === "string" ? { activeForm: input.activeForm } : {}),
          ...(nextDesc ? { description: nextDesc } : {}),
          status: nextStatus,
          aiStatus: nextStatus,
          touchedAt: e.id,
        };
        s.tasks.set(id, updated);
        if (nextStatus === "completed" || nextStatus === "cancelled") clearCarriedTodo(st, updated, s);
      }
      s.last = "task";
      syncHold(st, s);
    }
  }

  return finalizeTodoList(st);
}

/** 一覧の中身の印（手で隠した一覧と同じかを見分ける。中身・状態・手の印が変わったら別の印になり、また出す） */
export const todoSignature = (items: readonly TodoItem[]): string =>
  items.map((t) => `${t.key}\t${t.status}\t${t.manual ?? ""}\t${t.content}`).join("\n");

/**
 * ToDo のピルの出し方:
 * full = ふつう / done = いまの作業がすべて完了（控えめに）/ carried = 持ち越しのできなかった項目だけ / hidden = 出さない。
 * 取りやめ（cancelled）は分母・分子から外し、取りやめだけでいまの作業が終われば 0/0 は出さない。
 * できなかった項目が items か持ち越しに残っていれば、done にはせず full または carried を保つ
 */
export function todoVisibility(list: TodoList, hidden: string): "full" | "done" | "carried" | "hidden" {
  const countable = list.items.filter((t) => t.status !== "cancelled");
  const hasFailedInItems = countable.some((t) => t.status === "failed");
  const hasCarried = list.carriedFailed.length > 0;
  const itemsHidden = countable.length === 0 || (hidden !== "" && hidden === todoSignature(list.items));
  if (itemsHidden) return hasCarried ? "carried" : "hidden";
  if (hasFailedInItems || hasCarried) return "full";
  return countable.every((t) => t.status === "completed") ? "done" : "full";
}
