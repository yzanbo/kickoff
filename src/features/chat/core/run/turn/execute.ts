// 1 回の実行: 作業場所を決めて PATH を待ち、プロバイダーを動かして（AI のツールの MCP サーバーを開け閉めし、登録した contributor の包みの中で動かす）、結果をチャットに反映する
import { shellPathSettled } from "@/foundation/core/system/exec";
import { systemClock } from "@/foundation/core/clock";
import { errorMessage } from "@shared/foundation/errors";
import { currentBranch } from "@/foundation/core/workplace/reads";
import { networkStoppedSubagents } from "@shared/chat/subagents";
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { CompactTrigger } from "@shared/ai/turnEvents";
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import { NO_CONTEXT_LIMITS } from "@shared/chat/contextLimits";
import { compactPromptFor } from "@shared/chat/prompts";
import { PROVIDER_AUTH_MODE_LABELS } from "@shared/settings/types";
import { providerCan } from "@shared/ai/providers";
import { turnRestrictions } from "@shared/chat/restrictionNotice";
import { isCommonProject } from "@shared/projects/kinds";
import type { McpToolHost } from "@/foundation/core/aiTools/host";
import { AiToolRegistry } from "@/foundation/core/aiTools/registry";
import { resolveWorkdir } from "@/features/chat/core/turnFolders";
import { SANDBOX_OFF_UNSUPPORTED } from "@/features/chat/core/restrictions";
import { CHAT_TOOLS_HEAD, chatToolGroups } from "@/features/chat/core/tools/chatTools";
import { aiTurnOf } from "@/features/chat/core/tools/aiTurn";
import { knownModel, type ProviderTurnParams, type ProviderTurnResult } from "@/features/ai/core/index";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import { recordEvent } from "@/features/chat/core/run/record";
import type { TurnOutcome } from "@/features/chat/core/run/machine/types";
import type { ChatRun } from "@/features/chat/core/run/chatRun";
import { lastCutId } from "@/features/chat/core/run/machine/marks";
import type { PerTurn, TurnEndInfo, TurnRequest } from "./contributor";
import { byOrder, collectTurnParts, toProviderParams } from "./params";
import { standingForTurn } from "./standing";
import { chatTurnParts } from "./chatParts";
import { callbacksFor } from "./providerEvents";
import { stoppedWorkflows } from "@/features/chat/core/workflowResume";
import { applyResult } from "./result";
import { recordPlannedEffort } from "./plannedEffort";
import { turnUltracode } from "./ultracode";
import { createWorkflowRecorder } from "./workflowRecorder";

/**
 * 1 回の実行を最後まで進める: 作業場所を決めてプロバイダーを動かし、結果をチャットに反映する。作業中の様子（裏の作業・再試行・圧縮中・作業中のチャットへの操作）は
 * チャットの run に書く（画面には殻が配る）。失敗はチャットの失敗として記録する（投げない）。中断は signal で伝わる
 */
export async function executeTurn(deps: RunnerDeps, runtime: ChatRun, request: TurnRequest, signal: AbortSignal): Promise<TurnOutcome> {
  const { chatId, prompt, promptId, images, compact = false, compactTrigger } = request;
  const { store, providers } = deps;
  // 実行に足すもの（チャット自身と、上の機能が登録したもの）
  const contributors = [chatTurnParts(deps, runtime), ...(deps.contributors ?? [])];
  // 1 回の作業の値（contributor と AI のツールが同じ入れ物を使う）
  const values = new Map<string, unknown>();
  const perTurn: PerTurn = <T>(key: string, init: () => T): T => {
    if (!values.has(key)) values.set(key, init());
    return values.get(key) as T;
  };
  // 作業した場所と、始めたときのブランチ（調べ終える前に失敗した・Git でない・ブランチから外れていれば null）
  let turnDir: string | null = null;
  // この実行より前の記録（止まったサブエージェントを、この実行の分だけ数えるため）
  let since = 0;
  // 作業の終わりにすること（contributor の afterTurn を後の order から。集める前に失敗・中断しても 1 回だけ）
  let ended = false;
  let localCommand = false;
  const workflows = createWorkflowRecorder({ chatId, store, clock: deps.clock ?? systemClock, signal, add: (event) => recordEvent(store, runtime, event) });
  const endTurn = async (end: Pick<TurnEndInfo, "status" | "network" | "sessionId" | "error">) => {
    if (ended) return;
    ended = true;
    for (const c of byOrder(contributors).reverse()) await c.afterTurn?.({ chatId, request, since, cwd: turnDir, perTurn, localCommand, ...end });
  };
  /**
   * 作業の途中で AI がブランチを替えていたら、最後に作業したブランチを覚え直す（結果を書く前に。外れていれば・読めなければ前のまま）。
   * 始めにブランチから外れていても、作業中にブランチを取り出すことがあるので読み直す。
   */
  const rememberEndBranch = async () => {
    const branch = turnDir ? await currentBranch(turnDir) : null;
    const chat = store.chats.get(chatId);
    if (branch && chat && branch !== chat.branch) store.chats.update(chatId, { branch });
  };
  try {
    // エージェントの CLI は、ログインシェルの PATH を読み直し終えてから起こす（コアのプロセスの起動の直後だけ待つ。system/exec.ts）
    await shellPathSettled();
    const chat = store.chats.get(chatId)!;
    localCommand = !compact && !images?.length && providers[chat.provider].isLocalCommand?.(prompt) === true;
    const project = store.projects.get(chat.project_id)!;
    const cwd = await resolveWorkdir(chat, project);
    turnDir = cwd;
    // 作業しているブランチを覚えておく（ワークツリーを片付けたあとも、どのブランチの作業だったか分かるように。外れていれば前のまま）。
    // 送ったので、ワークツリーを片付けた印は外す（チップはもとから本体。説明に片付けたブランチを添えるのは次に送るまで）
    const branch = await currentBranch(cwd);
    store.chats.update(chatId, { turn_started_at: (deps.clock ?? systemClock).iso(), finished_worktree_branch: null, ...(branch ? { branch } : {}) });
    since = store.events.latestId(chatId) ?? 0;
    // 上限に近づいて自動で圧縮する前に足す圧縮前指示（手で圧縮する実行には足さない）と、圧縮したら（手で・自動のどちらも）預かった指示より先に送る圧縮後指示
    const preCompactText = compact ? null : compactPromptFor("pre", store.settings.get(), project);
    const postCompactText = compactPromptFor("post", store.settings.get(), project);
    // 砂場をかけるか（計画モード・［AI で整える］・共通のチャットは、チャットの値によらずかける）。砂場なしにできない AI は動かさない
    const useSandbox = turnRestrictions(chat, isCommonProject(project)).sandbox;
    if (!useSandbox && !providerCan(chat.provider, "sandbox_off")) throw new Error(SANDBOX_OFF_UNSUPPORTED);

    // 動かし始める前（作業場所・ブランチを調べている間）に止められたら、プロバイダーを動かさずに中断で終える（中断済みの signal には abort の知らせが来ない）
    const result: ProviderTurnResult = signal.aborted ? { status: "cancelled", sessionId: chat.session_id } : await runProvider();
    async function runProvider(): Promise<ProviderTurnResult> {
      // ログインの仕方（API キーにしたのに置いていない・開けなければ、動かさずに分かる文で止める）
      const auth = (await deps.providerKeys?.authFor(chat.provider)) ?? { mode: "subscription" as const, apiKey: null };
      if (auth.mode === "api_key" && !auth.apiKey) throw new Error(`${providers[chat.provider].label} のログインの仕方が「${PROVIDER_AUTH_MODE_LABELS.api_key}」ですが、API キーを読めませんでした。設定の AI の欄で API キーを置き直してください`);
      // その AI のモデルの一覧にない名前（ほかの AI のモデルなど）は外し、その AI の既定で動かす。チャットにも直して残す
      const model = await knownModel(chat.provider, providers[chat.provider], chat.model);
      // このあとは直したあとのチャットで組み立てる（作業を始めたときのモデルとして覚える所がある）
      const current = model === chat.model ? chat : store.chats.update(chatId, { model, ...NO_CONTEXT_LIMITS });
      if (!compact) await recordPlannedEffort(deps, runtime, current, model, cwd);
      const recorded: ((event: ChatEvent) => void)[] = [];
      const mcpWatchers: ((servers: McpServerStatus[]) => void)[] = [];
      const callbacks = callbacksFor(deps, runtime, current, compact, compactTrigger ?? compactTriggerOf(prompt, compact), { pre: preCompactText, post: postCompactText }, {
        record: (event) => recorded.forEach((fn) => fn(event)),
        mcpStatus: (servers) => mcpWatchers.forEach((fn) => fn(servers)),
        workflow: workflows.note,
      });
      // 実行に足すものを order の順に集める
      const phase = runtime.run.phase;
      const kind = phase.kind === "turn" ? phase.turn : compact ? "compact" : "message";
      const parts = await collectTurnParts(contributors, {
        chat: current,
        project,
        cwd,
        kind,
        localCommand,
        request,
        marks: runtime.marks,
        signal,
        requestApproval: callbacks.requestApproval,
        perTurn,
        record: (event) => void recordEvent(store, runtime, event),
      });
      recorded.push(...parts.onRecord);
      mcpWatchers.push(...parts.onMcpStatus);
      const params: ProviderTurnParams = toProviderParams(current, parts, {
        cwd,
        prompt,
        promptId,
        images,
        model,
        ultracode: await turnUltracode(current, model, providers[chat.provider], { clock: deps.clock ?? systemClock, signal }),
        compact: compact || prompt.trim() === "/compact", // 手で頼んだ圧縮（送信待ちの圧縮の行・チャット欄に書いた /compact）
        auth,
        cb: callbacks,
        signal,
      });
      // AI の操作ツールは、この実行の鍵でコアの MCP サーバーに出し、プロバイダーにはその接続先（endpoints）だけを渡す（どの CLI でも同じツール。終わったら鍵を捨てる）
      let tools: ReturnType<McpToolHost["open"]> | null = null;
      try {
        // chat の組と、上の機能が出した組を、レジストリが order の順に並べて作業ごとに開く
        const registry = new AiToolRegistry([...chatToolGroups(deps), ...(deps.aiTools?.() ?? [])]);
        // ツールの待ち時間に上限のある AI は、ツールを上限より前に答えさせ、あとの結果を次の指示で伝える（止めの印はあとでチャットを止める・消すでも止まる）
        const late = deps.lateTools?.forTurn(chat.id, chat.provider, signal) ?? null;
        const turn = aiTurnOf(current, cwd, callbacks.requestApproval, late?.signal ?? signal, perTurn, late?.lateAnswer);
        tools = deps.toolHost?.open(registry.serversFor(turn, { kickoff_chat: CHAT_TOOLS_HEAD })) ?? null;
        const endpoints = tools?.endpoints ?? [];
        // 登録した contributor の包み（診断の開け閉め・引き継ぎの印）の中でプロバイダーを動かす（包みが直した指定で動かし直すこともある）。
        // 様子の文脈は、包みが使うセッションを決めてから選ぶ（AI の切り替えは、前のセッションが消えていたら新しいセッションで動かし直す）
        const standing = standingForTurn(runtime.standing, parts.contexts);
        const given = { turnContext: null, resumeSessionId: params.resumeSessionId };
        const result = await parts.around((patch) => {
          const fix = patch?.(given) ?? given;
          const turnContext = localCommand ? null : standing.contextFor({ sessionId: fix.resumeSessionId, cutId: lastCutId(runtime.marks), compact: params.compact }, fix.turnContext);
          return providers[chat.provider].run({ ...params, resumeSessionId: fix.resumeSessionId, turnContext, tools: endpoints }, callbacks, signal);
        });
        // 届けた様子を覚え直す（最後まで終わった作業だけ）
        runtime.standing = standing.remember(result);
        return result;
      } finally {
        tools?.close();
      }
    }
    const network = result.status === "failed" && Boolean(result.network);
    await rememberEndBranch();
    workflows.close();
    applyResult(store, runtime, result, compact, since, network, localCommand, !compact && prompt.trim() === "/compact");
    // 作業の終わりにすること（引き継ぎの後始末・圧縮した作業の会話記録の乗り換えなど。登録した contributor の afterTurn）
    await endTurn({ status: result.status, network, sessionId: result.sessionId ?? null, error: result.error ?? null });
    const usageLimit = result.status === "failed" && !network ? result.usageLimit : undefined;
    if (!network) return { status: result.status, network, ...(usageLimit ? { usageLimit } : {}) };
    const stoppedAgents = providerCan(chat.provider, "claude_code_tools")
      ? networkStoppedSubagents(store.events.forSubagents(chatId), since).map((s) => ({ agentId: s.agentId!, description: s.description }))
      : [];
    return { status: result.status, network, stoppedAgents, stoppedWorkflows: stoppedWorkflows(store, chatId).map((run) => run.name) };
  } catch (e) {
    const message = errorMessage(e);
    workflows.close();
    // 失敗の後始末（引き継ぎの印を戻すなど）は、失敗を記録する前に
    await endTurn({ status: "failed", network: false, sessionId: null, error: message }).catch((err: unknown) => console.warn(`[turn] 作業の終わりにすることが失敗しました: ${errorMessage(err)}`));
    await rememberEndBranch();
    store.chats.update(chatId, { error: message, unread: true }); // 失敗も未読の印を付ける（見たら消える。失敗の印は失敗の扱いが決め、手当てまで残す。状態 failed は作業していないに戻ったときに殻が書く）
    recordEvent(store, runtime, { type: "error", message, turn_end: true });
    return { status: "failed", network: false };
  }
}

/**
 * この実行の中の圧縮のきっかけ: 手で圧縮した（圧縮のボタン = compact、チャット欄から /compact を送った）なら manual、ほかの指示の途中で起きた圧縮は、コンテキストが上限に近づいて Claude Code が自動で始めたもの
 */
function compactTriggerOf(prompt: string, compact: boolean): CompactTrigger {
  return compact || /^\/compact(?:\s|$)/.test(prompt.trimStart()) ? "manual" : "auto";
}

/** 次に送るものに一度だけ添える知らせを取り出す（取り出したら外す。利用者が作業場所を移す予約を取り消したときなど） */
export function takePendingNote(runtime: ChatRun): string | null {
  const note = runtime.pendingNote;
  runtime.pendingNote = null;
  return note;
}
