// プロバイダーからの知らせ: 途中経過は配るだけ、移り変わりに関わるもの（足す関数・圧縮中・自動の圧縮の前の指示・圧縮の記録）は殻へ出来事で渡し、
// 表示だけの値は run に書き（殻が配る）、記録は残し、承認依頼は回答を待つ
import { chosenPreviews } from "@shared/chat/questionPreviews";
import { isUnreadEvent } from "@shared/chat/state";
import { systemClock } from "@/foundation/core/clock";
import { SPENDING_NOTICES } from "@shared/ai/overage";
import type { Approval, ApprovalDecision, Question } from "@shared/chat/approvalTypes";
import type { ChatEvent, ChatEventData } from "@shared/chat/chatEvent";
import { DRAWING_TOOLS } from "@shared/chat/indexedTools";
import type { CompactTrigger } from "@shared/ai/turnEvents";
import { NO_COMPACT_MEASURE } from "@shared/chat/contextLimits";
import type { Chat } from "@shared/chat/types";
import type { ProviderCallbacks } from "@/features/ai/core/index";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import { recordEvent } from "@/features/chat/core/run/record";
import type { ChatRun } from "@/features/chat/core/run/chatRun";
import { STALE_AFTER_RESULTS } from "@shared/chat/todoList";
import { nextTodoSnapshot, type StoredTodoSnapshot } from "./todoSnapshot";

interface LoadedTodoSnapshot {
  snapshot: StoredTodoSnapshot | null;
  allowDuplicate: boolean;
}

/** DB から直近の写しを探すときのページサイズと最大ページ数（超長期チャットで全件読まない） */
const TODO_LOOKUP_PAGE = 50;
const TODO_LOOKUP_MAX_PAGES = 10;

/** そのセッションの直前の todo_snapshot を DB から引く（消去より前は読まず、切り替えや stale 経過の境界も返す） */
function loadLastTodoSnapshot(store: RunnerDeps["store"], chatId: number, sessionId: string): LoadedTodoSnapshot {
  let before: number | undefined;
  let switched = false;
  for (let page = 0; page < TODO_LOOKUP_MAX_PAGES; page++) {
    const batch = store.events.list(chatId, {
      types: ["todo_snapshot", "context_cleared", "provider_switched"],
      desc: true,
      limit: TODO_LOOKUP_PAGE,
      ...(before !== undefined ? { before } : {}),
    });
    if (batch.length === 0) break;
    for (const ev of batch) {
      if (ev.type === "context_cleared") return { snapshot: null, allowDuplicate: false };
      if (ev.type === "provider_switched") {
        switched = true;
        continue;
      }
      if (ev.type !== "todo_snapshot") continue;
      if (ev.data.session_id !== sessionId) {
        switched = true;
        continue;
      }
      const snapshot: StoredTodoSnapshot = {
        items: ev.data.items,
        ...(ev.data.explanation ? { explanation: ev.data.explanation } : {}),
      };
      if (switched) return { snapshot, allowDuplicate: true };
      const resultsAfter = store.events.list(chatId, {
        types: ["result"],
        after: ev.id,
        limit: STALE_AFTER_RESULTS + 1,
      });
      return { snapshot, allowDuplicate: resultsAfter.length > STALE_AFTER_RESULTS };
    }
    if (batch.length < TODO_LOOKUP_PAGE) break;
    before = batch[batch.length - 1].id;
  }
  return { snapshot: null, allowDuplicate: false };
}

/**
 * 圧縮だけの実行で圧縮したら、上限が「既定」のチャットの実測を消す（既定の枠は会話が長いと広がり、短くなると戻るので、圧縮の前に読んだ値は当てにならない。プロバイダーがこのあと次の枠を知らせなければ、次のやり取りで読み直す）。
 * 上限を選んだチャットの枠は会話の長さで変わらないので残す
 */
function forgetDefaultMeasure(store: RunnerDeps["store"], chatId: number): void {
  const chat = store.chats.get(chatId);
  if (chat?.auto_compact_tokens === null && chat.context_auto_compact_window !== null) store.chats.update(chatId, NO_COMPACT_MEASURE);
}

/**
 * プロバイダーからの知らせ: 途中経過は配るだけ、作業中の様子は run に書き（殻が画面に配る）、イベントは記録、承認依頼は回答を待つ（待つ間は回答待ち）
 */
export function callbacksFor(
  { store, approvals, bus, usage, clock }: RunnerDeps,
  runtime: ChatRun,
  chat: Chat,
  compact: boolean,
  compactTrigger: CompactTrigger,
  { pre: preCompactText, post: postCompactText }: { pre: string | null; post: string | null },
  /** AI が出した記録を足したとき・MCP サーバーの様子を知らせたとき（登録した contributor の onRecord・onMcpStatus）と、ワークフローの様子（workflowRecorder.ts） */
  { record: onRecord, mcpStatus, workflow }: { record: (event: ChatEvent) => void; mcpStatus: NonNullable<ProviderCallbacks["mcpStatus"]>; workflow: NonNullable<ProviderCallbacks["workflow"]> },
): ProviderCallbacks {
  const chatId = chat.id;
  const projectId = chat.project_id;
  const lastTodos = new Map<string, LoadedTodoSnapshot>();
  // 会話の圧縮だけをする実行（圧縮のボタン・圧縮前指示のあとの圧縮・チャット欄の /compact）
  const compactOnly = compact || compactTrigger === "manual";
  const isWorkflow = (taskId: string) => store.events.list(chatId, { types: ["workflow"] }).some((e) => e.type === "workflow" && e.data.task_id === taskId);
  return {
    subagentProgress: (subagent) => {
      bus?.publish({ type: "chat_subagent", project_id: projectId, chat_id: chatId, subagent });
    },
    commandOutput: (output) => {
      bus?.publish({ type: "chat_command_output", project_id: projectId, chat_id: chatId, output });
    },
    retry: (retry) => runtime.setDisplay({ retry }),
    // 手で圧縮する実行（圧縮のボタン）には発言を足さない（足すと、その返答が圧縮の実行の中に入り、未読・作業の終わりが残らない。「いま」は実行の終わりで送る）
    control: (control) => {
      if (!compact) runtime.setControl(control);
    },
    background: (background) => runtime.setDisplay({ background }),
    workflow,
    // MCP サーバーの様子は、受ける機能（プロジェクトの信頼）に渡すだけ（記録にも会話にも残さない）
    mcpStatus,
    // 上限を超えたあとの支払い（Claude の追加の使用枠・Codex のクレジット）で動き始めたら、どの作業から引かれたかが分かるようお知らせに残す（ステータスバーのチップも赤くなる）
    spending: (note) => {
      const message = SPENDING_NOTICES[chat.provider];
      if (usage?.noteSpending(chat.provider, note) && message) recordEvent(store, runtime, { type: "notice", message });
    },
    // 図のツールの中身は長いので、書き終えるまで画面に「図を描いています…」を出す（どれかを書いている間）
    toolInputStreaming: drawingTracker((drawingVisual) => runtime.setDisplay({ drawingVisual })),
    // 圧縮を始めた時刻は、終わるまで変えない（続けて始まったと知らされても、最初の時刻のまま。Claude Code は待っている間も 30 秒ごとに知らせ直す）
    // 圧縮の間は「いま」を預かり、終わったら伝える（AI は要約の記録 compact を先に出すので、圧縮後指示のあとになる）
    compacting: (active) => runtime.dispatch({ type: "compacting", active, at: (clock ?? systemClock).iso(), trigger: compactTrigger }),
    // 圧縮の直後のコンテキストの大きさは、作業の終わりを待たずにチャットへ書く（入力欄のメーターがすぐ縮む。作業の終わりには最後の応答の大きさで書き直す）
    context: (tokens) => {
      if (store.chats.get(chatId)?.context_tokens !== tokens) store.chats.update(chatId, { context_tokens: tokens });
    },
    // 自動圧縮の枠と始まる位置: 作業を始めたときと同じ AI・モデル・上限のときだけ残す（作業中に上限を変えると覚えた値は消えるので、
    // 変える前の設定で読んだ値で埋め直さない）。同じ値なら書かない（知らせ直さない）
    autoCompactMeasured: ({ window, threshold, enabled }) => {
      const now = store.chats.get(chatId);
      if (!now || now.provider !== chat.provider || now.model !== chat.model || now.auto_compact_tokens !== chat.auto_compact_tokens) return;
      if (now.context_auto_compact_window === window && now.context_auto_compact_threshold === threshold && now.context_auto_compact_enabled === enabled) return;
      store.chats.update(chatId, { context_auto_compact_window: window, context_auto_compact_threshold: threshold, context_auto_compact_enabled: enabled });
    },
    // 失敗は、手で圧縮したときだけお知らせに残す（自動の圧縮の失敗は too_few_groups なども含み Claude Code も知らせない。本当にあふれたら作業が失敗として残る）
    compactFailed: (reason) => {
      if (compactTrigger === "manual") recordEvent(store, runtime, { type: "notice", message: `会話の圧縮に失敗しました${reason ? `（${reason}）` : ""}` });
    },
    stream: (text) => {
      bus?.publish({ type: "chat_delta", project_id: projectId, chat_id: chatId, text });
    },
    // 自動の圧縮の前に圧縮前指示を足した: バッジ付きの自分の発言として残す（AI には前置きを付けて送っている）
    preCompactSent: (uuid) => {
      if (!preCompactText) return;
      // 圧縮が終わるまで、「いま」は預かる（圧縮前指示の作業に混ぜない）。圧縮か消去まで、もう足さない（記録から導く preCompactSent）
      runtime.dispatch({ type: "pre_compact_injected" });
      recordEvent(store, runtime, { type: "user", text: preCompactText, pre_compact: true, message_uuid: uuid });
    },
    // 合図のあと裏の作業を待って止まっていたので、Kickoff が発言を足して圧縮を走らせた: 何が起きたかをお知らせに残す（足した文は AI 向けなので発言にしない）
    preCompactNudged: () => {
      recordEvent(store, runtime, { type: "notice", message: "圧縮前指示が済んだあと、AI が裏の作業の終わりを待って止まっていたので、会話の圧縮を始めるよう Kickoff が促しました" });
    },
    emit: (event) => {
      // 1 件だけ止めたワークフローの終わりは、次に Claude Code が起きたときにもう一度届く。ワークフローだという印がないので、記録と突き合わせて外す
      if (event.type === "subagent" && event.status !== "running" && isWorkflow(event.task_id)) return;
      if (event.type === "init" && event.session_id !== store.chats.get(chatId)?.session_id) {
        store.chats.update(chatId, { session_id: event.session_id });
      }
      // 手で圧縮する実行の圧縮は、頼んだきっかけで残す（自動の圧縮の前の指示のあとに Runner が続けた圧縮は auto）
      const saved = recordEvent(store, runtime, event.type === "compact" && compact ? { ...event, trigger: compactTrigger } : event);
      // 圧縮した（記録を残してから）: 圧縮後指示があれば、預かった指示の先頭に置く（step の compacted）
      if (event.type === "compact") runtime.dispatch({ type: "compacted", post: postCompactText, compactRun: compact });
      if (event.type === "compact" && compactOnly) forgetDefaultMeasure(store, chatId);
      onRecord(saved);
      // 作業中でも、AI の文章の返答が届いたら未読にする（一番下まで見ると既読。要約の途中経過では付けない）
      if (!compact && isUnreadEvent(saved) && !store.chats.get(chatId)?.unread) store.chats.setUnread(chatId, true);
    },
    requestApproval: async (req, approvalSignal) => {
      const { approval, decision } = approvals.request({ chatId, projectId }, req, approvalSignal);
      recordEvent(store, runtime, {
        type: "approval",
        approval_id: approval.id,
        kind: approval.kind,
        tool_name: approval.tool_name,
        title: approval.title,
      });
      const answer = await decision;
      recordEvent(store, runtime, resolvedRecord(approval, answer));
      return answer;
    },
    // Claude Code 以外の AI が知らせた ToDo 一覧を同じ会話の直前の写しに重ね、変化や境界経過があれば todo_snapshot として残す
    todos: (update) => {
      if (!update.session_id) return;
      let cached = lastTodos.get(update.session_id);
      if (!cached) {
        cached = loadLastTodoSnapshot(store, chatId, update.session_id);
        lastTodos.set(update.session_id, cached);
      }
      const next = nextTodoSnapshot(cached.snapshot ?? undefined, update, { allowDuplicate: cached.allowDuplicate });
      if (!next) return;
      lastTodos.set(update.session_id, { snapshot: next, allowDuplicate: false });
      recordEvent(store, runtime, {
        type: "todo_snapshot",
        session_id: update.session_id,
        items: next.items,
        ...(next.explanation ? { explanation: next.explanation } : {}),
      });
    },
  };
}

/**
 * 承認・質問に答えた記録。AI からの質問に答えたときは、何と答えたか（選んだままの回答と添付・選んだ選択肢の図）も残す（画面は「質問への回答」の吹き出し）。
 * 拒否は、利用者が書いた理由と添付を残す（画面は「拒否の理由」の吹き出し。中断で拒否になったときは plain がないので残さない）
 */
function resolvedRecord(approval: Approval, answer: ApprovalDecision): ChatEventData {
  const base = { type: "approval_resolved" as const, approval_id: approval.id, kind: approval.kind };
  if (answer.action === "answer") {
    const previews = chosenPreviews((approval.input.questions as Question[] | undefined) ?? [], answer.plain ?? answer.answers);
    return {
      ...base,
      action: "answer",
      answers: answer.plain ?? answer.answers,
      ...(answer.attachments ? { attachments: answer.attachments } : {}),
      ...(previews ? { previews } : {}),
    };
  }
  if (answer.action === "deny") {
    return { ...base, action: "deny", ...(answer.plain ? { message: answer.plain } : {}), ...(answer.attachments ? { attachments: answer.attachments } : {}) };
  }
  return { ...base, action: answer.action };
}

/** 図のツール（DRAWING_TOOLS）の入力を書いている数を数え、書き始めたら true、全部書き終えたら false を渡す（ほかのツールは見ない） */
export function drawingTracker(set: (drawing: boolean) => void): (toolName: string, active: boolean) => void {
  let writing = 0;
  return (toolName, active) => {
    if (!DRAWING_TOOLS.has(toolName)) return;
    writing = Math.max(0, writing + (active ? 1 : -1));
    if (active && writing === 1) set(true);
    else if (!active && writing === 0) set(false);
  };
}
