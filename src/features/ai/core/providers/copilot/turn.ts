import { effortWithin } from "@shared/ai/effort";
import { errorMessage } from "@shared/foundation/errors";
import { isNetworkError } from "@shared/ai/networkErrors";
import { todoStatusOf } from "@shared/ai/todoStatus";
import { createStopper, failureFlags, type Stopper } from "@/features/ai/core/providers/shared/turnLifecycle";
import { setCompacting, tellFailedNotice } from "@/features/ai/core/providers/shared/events";
import type { ProviderCallbacks, ProviderTurnParams, ProviderTurnResult } from "@/features/ai/core/providers/types";
import { copilotCompactRatio } from "@shared/ai/autoCompact";
import { contextWindowOf } from "./catalog";
import { byokProvider, copilotSandbox, mcpServersOf, runtimeEnv, turnPrompt } from "./config";
import { createEventState, handleEvent, type EventState } from "./events";
import { noteSyncSince, syncStart } from "@/foundation/core/system/stallWatch";
import { createPermissionHandler, createPreToolUseHook, createUserInputHandler } from "./permissions";
import type { CopilotClientFactory, CopilotClientLike, CopilotSessionLike, SessionConfig } from "./sdk";
import { CLIENT_INFO } from "@/features/ai/core/providers/shared/process";

export interface TurnDeps {
  clientFactory: CopilotClientFactory;
  /** ランタイムに渡す環境変数の元（process.env） */
  baseEnv: Record<string, string | undefined>;
  /** ターン終了前に readSqlTodos の完了を待つ上限（既定 2000ms。テストから差し替え可能） */
  todoDrainTimeoutMs?: number;
}

/** ターン終了前に読みかけの SQL ToDo を待つ最大時間 */
const TODO_DRAIN_TIMEOUT_MS = 2000;

/** 手を空けたときの結果 */
export function turnResult(state: EventState, sessionId: string, aborted: boolean): ProviderTurnResult {
  const context = state.usage ? { context: { tokens: state.usage.tokens, window: state.usage.window } } : {};
  if (aborted) return { status: "cancelled", sessionId, ...context };
  if (state.error) {
    // 失敗の種類が使用枠の上限か（Copilot の errorType: rate_limit = 回数の上限・quota = プレミアムリクエストの枠）
    const limit = state.error.type === "rate_limit" || state.error.type === "quota";
    return { status: "failed", sessionId, error: state.error.message, ...context, ...failureFlags(state.error.message, { usageLimit: limit }) };
  }
  return { status: "completed", sessionId, result: state.lastText, ...(state.lastEventId ? { lastMessageId: state.lastEventId } : {}), ...context };
}

/** セッションの設定（作るときと続けるときで同じ。続けるときも砂場・MCP・承認の関数は渡し直す） */
function sessionConfig(params: ProviderTurnParams, cb: ProviderCallbacks, signal: AbortSignal, effort: string | null, contextWindow: number | null): SessionConfig {
  const deps = { params, cb, signal };
  const byok = byokProvider(params.auth, params.model);
  const model = byok?.model ?? params.model;
  const sandbox = copilotSandbox(params);
  const tools = params.tools ?? [];
  return {
    clientName: CLIENT_INFO.title,
    workingDirectory: params.cwd,
    additionalDirectories: params.additionalDirectories,
    streaming: true,
    permissionMode: "manual",
    // Kickoff のチャットでは AI 自身のメモリを使わせない（覚えてほしいことは人が AGENTS.md に書く）
    memory: { enabled: false },
    onPermissionRequest: createPermissionHandler(deps),
    onUserInputRequest: createUserInputHandler(deps),
    hooks: { onPreToolUse: createPreToolUseHook(deps) },
    ...(model ? { model } : {}),
    ...(effort ? { reasoningEffort: effort } : {}),
    // 自動圧縮の上限は、モデルの上限に対する割合で渡す（上限が分からなければ渡さず、Copilot の既定で動かす）
    ...(params.autoCompactTokens !== null && contextWindow !== null
      ? { infiniteSessions: { enabled: true, backgroundCompactionThreshold: copilotCompactRatio(params.autoCompactTokens, contextWindow) } }
      : {}),
    ...(params.systemPrompt ? { systemMessage: { content: params.systemPrompt } } : {}),
    ...(tools.length > 0 ? { mcpServers: mcpServersOf(tools) } : {}),
    ...(sandbox ? { sandboxConfig: sandbox } : {}),
    ...(byok ? { provider: byok.provider } : {}),
  };
}

/**
 * 1 回の実行（ランタイムを起こす → セッションを作る / 続ける → 送る → 手が空いたら（session.idle）結果）。
 * 作業中に足す発言は send の immediate（control.tell）、止めるのは abort。チャット欄の /compact は history.compact
 */
export async function runCopilotTurn(deps: TurnDeps, params: ProviderTurnParams, cb: ProviderCallbacks, signal: AbortSignal): Promise<ProviderTurnResult> {
  if (signal.aborted) return { status: "cancelled", sessionId: params.resumeSessionId };
  const compactOnly = params.compact;
  if (compactOnly && !params.resumeSessionId) return { status: "failed", sessionId: null, error: "まだ圧縮する会話がありません" };
  const state = createEventState();
  let client: CopilotClientLike | null = null;
  let session: CopilotSessionLike | null = null;
  let sessionId = params.resumeSessionId;
  let started = false;
  let compacts = 0;
  let finish!: (aborted: boolean) => void;
  const done = new Promise<boolean>((resolve) => (finish = resolve));
  let unsubscribe: (() => void) | null = null;
  let ended = false;
  const stopTodos = () => {
    ended = true;
    unsubscribe?.();
    unsubscribe = null;
  };
  let todoDirty = false;
  let todoRunning: Promise<void> | null = null;

  // 止めたら abort。手が空かなければ（session.idle が来なければ）、待ったあとに中断で返す
  let stopper: Stopper | null = null;
  try {
    client = deps.clientFactory({ env: runtimeEnv(deps.baseEnv, params.env), cwd: params.cwd });
    const pid = await client.start();
    if (pid !== null) params.onAgentSpawned?.(pid);
    // 深さと自動圧縮の上限を決めるのに、そのモデルの行が要る（一覧が読めない・一覧にないモデルなら undefined）
    const wanted = params.model && (params.effort || params.autoCompactTokens !== null);
    const model = wanted ? (await client.listModels().catch(() => [])).find((m) => m.id === params.model) : undefined;
    // 深さはそのモデルが持つ中に寄せる（画面のバッジと同じ effortWithin。一覧が読めなければそのまま）
    const effort = params.effort && params.model ? effortWithin(params.effort, model?.supportedReasoningEfforts ?? []) : params.effort;
    const config = sessionConfig(params, cb, signal, effort, contextWindowOf(model));
    session = sessionId ? await client.resumeSession(sessionId, config) : await client.createSession(config);
    sessionId = session.sessionId;
    state.sessionId = sessionId;
    const activeSession = session;
    const activeId = sessionId;
    const scheduleTodoRead = () => {
      if (ended || signal.aborted) return;
      todoDirty = true;
      if (todoRunning) return;
      todoRunning = (async () => {
        while (todoDirty && !ended && !signal.aborted) {
          todoDirty = false;
          const gen = ++state.todoGen;
          const rows = await activeSession.readSqlTodos().catch(() => []);
          if (ended || signal.aborted || state.todoGen !== gen || rows.length === 0) continue;
          cb.todos?.({
            session_id: activeId,
            items: rows.map((r) => {
              const description = typeof r.description === "string" ? r.description.trim() : "";
              return {
                id: typeof r.id === "string" && r.id ? r.id : null,
                content: String(r.title ?? ""),
                status: todoStatusOf(r.status),
                ...(description ? { description } : {}),
              };
            }),
            merge: false,
          });
        }
      })().finally(() => {
        todoRunning = null;
      });
    };
    unsubscribe = session.on((event) => {
      if (event.type === "user.message" || event.type === "assistant.turn_start" || event.type === "session.error") started = true;
      if (event.type === "session.compaction_complete" && event.data.success) compacts++;
      if (event.type === "session.todos_changed") {
        // Copilot の SQL 表はサブエージェントも書き換えるため agentId に関わらず読み直す（空・失敗では前の一覧を残し、連続通知は畳み込む）
        scheduleTodoRead();
      }
      // 1 件の処理に名前を付けて詰まりの見張りに知らせる（system/stallWatch.ts）
      const start = syncStart();
      handleEvent(event, cb, state);
      noteSyncSince(start, () => `provider:copilot:${event.type}`);
      // 送る前の手の空き（続けたときの知らせなど）は数えない
      if (event.type === "session.idle" && started) finish(Boolean(event.data.aborted));
    });
    cb.emit({ type: "init", session_id: sessionId, ...(config.model ? { model: config.model } : {}), permission_mode: params.permissionMode, effort });
    stopper = createStopper(signal, { interrupt: () => void session?.abort().catch(() => {}), onForced: () => finish(true) });
    // 起動の途中（ここまで）で止められていたら、指示を送らずに中断で返す
    if (signal.aborted) return { status: "cancelled", sessionId };

    if (compactOnly) {
      setCompacting(state, cb, true);
      const before = state.usage?.tokens ?? 0;
      const res = await session.compact();
      // SDK が圧縮の知らせを出さなかったときだけ、ここで記録を残す
      if (res.success && compacts === 0) cb.emit({ type: "compact", trigger: "manual", pre_tokens: before });
      if (!res.success) cb.compactFailed?.(null);
      return { status: res.success ? "completed" : "failed", sessionId, ...(res.success ? {} : { error: "会話を圧縮できませんでした" }) };
    }

    const active = session;
    await active.send({ prompt: turnPrompt(params) });
    started = true;
    cb.control?.({
      tell: (text) => {
        // 受け付けたあとで送れなかったら、記録だけ残って届かないままにせず知らせる
        void active.send({ prompt: text, mode: "immediate" }).catch((e: unknown) => cb.emit(tellFailedNotice(1, errorMessage(e))));
        return true;
      },
      stopTask: async () => {},
    });
    const aborted = (await done) || signal.aborted;
    if (!aborted && todoRunning) {
      let onAbort!: () => void;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutMs = deps.todoDrainTimeoutMs ?? TODO_DRAIN_TIMEOUT_MS;
        await Promise.race([
          todoRunning,
          new Promise<void>((resolve) => {
            onAbort = resolve;
            if (signal.aborted) resolve();
            else {
              signal.addEventListener("abort", onAbort, { once: true });
              timer = setTimeout(resolve, timeoutMs);
            }
          }),
        ]);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      }
    }
    stopTodos();
    return turnResult(state, sessionId, aborted);
  } catch (e) {
    const message = errorMessage(e);
    return { status: signal.aborted ? "cancelled" : "failed", sessionId, error: message, ...(isNetworkError(message) ? { network: true } : {}) };
  } finally {
    stopTodos();
    stopper?.dispose();
    cb.control?.(null);
    if (state.compacting) cb.compacting?.(false);
    await session?.disconnect().catch(() => {});
    await client?.stop().catch(() => {});
  }
}
