// Claude の 1 回の実行（SDK の query を開き、メッセージを 1 件ずつ記録係 turnTracker と部品に配る）
import { claudeEffort, MCP_SERVERS_DELIVERY, SETTINGS_DELIVERY, type Options } from "./wire";
import type { ClaudeSdk } from "./sdk";
import { createBackgroundTracker } from "./background";
import { createTurnOver } from "./turnOver";
import { createCommandOutputWatcher } from "./commandOutput";
import { createInputChannel } from "./input";
import { createPreCompactGate, preCompactHook } from "./preCompact";
import { createCanUseTool } from "./approvals";
import { mcpServersOf, toolAllowList } from "./mcpServers";
import { mcpjsonNames, mcpStarter } from "./projectMcps";
import { createCompactMeasure } from "./compactMeasure";
import { createMcpStatusWatcher } from "./mcpStatus";
import { agentSpawnNotes } from "./spawnNotes";
import { claudeTurnEnv } from "./env";
import { createMessageState, emitSdkMessage } from "./messages";
import { effortHooks, mergeHooks } from "./effortHook";
import { KICKOFF_DISALLOWED_TOOLS, turnContextHook, turnHooks, toAllowedTools, toDeniedTools } from "./policy";
import { claudeSandboxOption } from "./sandbox";
import { createTurnTracker } from "./turnTracker";
import { createUltracodeNotice } from "./ultracodeNotice";
import { createWorkflowTracker } from "./workflows";
import type { ProviderCallbacks, ProviderTurnParams, ProviderTurnResult } from "@/features/ai/core/providers/types";
import { noteSyncSince, syncStart } from "@/foundation/core/system/stallWatch";

/** 実行に要るもの（SDK の query 関数・Claude Code の実行ファイル） */
export interface ClaudeRunDeps {
  query: ClaudeSdk["query"];
  executable: string | undefined;
}

/** SDK に渡す設定（ultracode と規模・ファストモード・自動圧縮の枠・権限の deny・止める .mcp.json の MCP） */
function settingsOf(params: ProviderTurnParams): NonNullable<Exclude<Options["settings"], string>> {
  const deny = toDeniedTools(params.gate.hiddenDirs);
  const stopped = mcpjsonNames(params.stoppedMcps);
  return {
    // オフもいつも渡す（省くと、設定ファイルの ultracode: true でオンになる）
    ultracode: params.ultracode !== null,
    ...(params.ultracode?.size ? { workflowSizeGuideline: params.ultracode.size } : {}),
    ...(params.fastMode ? { fastMode: true } : {}),
    // 圧縮はこの枠の手前で始まる（モデルの上限より大きければ Claude Code が収める）
    ...(params.autoCompactTokens !== null ? { autoCompactWindow: params.autoCompactTokens } : {}),
    ...(deny.length > 0 ? { permissions: { deny } } : {}),
    ...(stopped.length > 0 ? { disabledMcpjsonServers: stopped } : {}),
  };
}

export async function runClaudeTurn(deps: ClaudeRunDeps, params: ProviderTurnParams, cb: ProviderCallbacks, signal: AbortSignal): Promise<ProviderTurnResult> {
  const abortController = new AbortController();
  const onAbort = () => abortController.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  // 渡されたときにもう止められていたら、知らせは来ないのでここで止める
  if (signal.aborted) onAbort();

  const canUseTool = createCanUseTool(cb);
  // AI の操作ツール（埋め込みブラウザ・DB・チャット）は、コアの MCP サーバーの接続先に HTTP でつなぐ（中身と承認はコアが持つ）
  const tools = params.tools ?? [];
  const mcpServers = mcpServersOf(tools);
  const tracker = createTurnTracker(params.resumeSessionId);

  // 入力はストリーミング（作業中に発言を足す・裏の作業を止めるため、返答が終わり裏の作業もなくなるまで開いておく）
  const input = createInputChannel(params.prompt, params.promptId);
  // 入力を閉じる時（Claude Code が本当に手が空いたとき）。足した発言で次の返答が始まりうるので、足したことも知らせる
  const turnOver = createTurnOver(() => input.close());
  const push = (text: string, uuid?: string) => {
    const ok = input.push(text, uuid);
    if (ok) turnOver.pushed();
    return ok;
  };
  // 実行中のコマンドの出力（Claude Code が書いているファイルを読み続け、終わる前から画面に届ける）
  const commandOutput = createCommandOutputWatcher((output) => cb.commandOutput?.(output));
  // 上限に近づいて自動で圧縮する前に、圧縮前指示を足して済ませてもらう（PreCompact フックで圧縮を止める）
  const preCompact = params.preCompact
    ? createPreCompactGate({ ...params.preCompact, push, onSent: (uuid) => cb.preCompactSent?.(uuid), onNudged: (uuid) => cb.preCompactNudged?.(uuid) })
    : null;
  // Claude Code のプロセスの pid を知らせる（コアのプロセスが落ちたときに、メインが作り直す前に止める）
  const spawnNotes = agentSpawnNotes(params.onAgentSpawned);
  const sandbox = claudeSandboxOption(params.sandbox, params.sandboxOff);
  // Claude Code の環境。途中で起動する .mcp.json の MCP の変数も、この環境で開く
  const env = claudeTurnEnv(params);
  let mcpStatus: ReturnType<typeof createMcpStatusWatcher> | null = null;
  let compactMeasure: ReturnType<typeof createCompactMeasure> | null = null;
  let ultracodeNotice: ReturnType<typeof createUltracodeNotice> | null = null;
  try {
    const q = deps.query({
      prompt: input.messages,
      options: {
        ...spawnNotes.options,
        cwd: params.cwd,
        additionalDirectories: params.additionalDirectories,
        model: params.model || undefined,
        // 決めていなければ指定しない（SDK とモデルの既定に任せる）
        effort: claudeEffort(params.effort),
        systemPrompt: { type: "preset", preset: "claude_code", append: params.systemPrompt },
        // ユーザーの ~/.claude（CLAUDE.md・スキル等）とリポジトリの設定を Claude Code と同様に読み込む
        settingSources: ["user", "project", "local"],
        permissionMode: params.permissionMode,
        // AI の操作ツールのうち、聞かずに使わせるもの（埋め込みブラウザの見るだけのもの・DB とチャットのツールのすべて = 承認と断りはツールの中で行う）。
        // 埋め込みブラウザの開く・押す・打つ・JS は権限モードと承認に従う
        // ultracode を効かせる作業では、ワークフローを始める承認を省く（オンにしたことが許可。中のサブエージェントの承認は権限モードのまま）
        allowedTools: [...toAllowedTools(params.gate.allowedCommands), ...toolAllowList(tools), ...(params.ultracode ? ["Workflow"] : [])],
        // Kickoff のチャットでは使わせないツール（PushNotification・EnterWorktree / ExitWorktree。理由は KICKOFF_DISALLOWED_TOOLS）
        disallowedTools: KICKOFF_DISALLOWED_TOOLS,
        // AI の操作ツールの接続先は、鍵の見出しを Claude Code の起動の引数に載せないよう標準入力の initialize で渡す
        // （同梱の Claude Code は SDK と同じ版なので読める。決めずにおくと SDK が廃止予定の警告を出す）
        ...(Object.keys(mcpServers).length > 0 ? { mcpServers, ...MCP_SERVERS_DELIVERY } : {}),
        canUseTool,
        resume: params.resumeSessionId ?? undefined,
        abortController,
        env,
        pathToClaudeCodeExecutable: deps.executable,
        hooks: mergeHooks(turnHooks(params, cb), effortHooks((event) => cb.emit(event)), {
          ...(preCompact ? { PreCompact: [preCompactHook(preCompact)] } : {}),
          // このチャットの文脈（子チャットの親など）は、実行の初めの指示に添える
          ...(params.turnContext ? { UserPromptSubmit: [turnContextHook(params.turnContext)] } : {}),
        }),
        includePartialMessages: true,
        // AI に見せないノートは権限の deny にも入れる（Grep・Glob の結果から外す。砂場を切ったチャットでも効く）
        settings: settingsOf(params),
        // Bash を砂場に入れ、書ける場所を作業場所・ノートのフォルダ・決まりの例外だけにする（止めるのは OS）
        ...(sandbox ? { sandbox } : {}),
        // 設定と砂場の設定は、起動の引数に載せずに標準入力の initialize で渡す（理由は SETTINGS_DELIVERY）
        ...SETTINGS_DELIVERY,
      },
    });

    // MCP サーバーの様子（Kickoff の道具は除く）。作業の初め（init）・途中で起動したとき・つなぎ直したときに読む
    mcpStatus = cb.mcpStatus ? createMcpStatusWatcher(q, cb.mcpStatus, new Set(tools.map((t) => t.name))) : null;
    const refreshMcps = () => mcpStatus?.refresh();
    // 自動圧縮の枠と始まる位置（作業の初め・初めの返答・圧縮のあとに読む）
    compactMeasure = createCompactMeasure(q, params.autoCompactTokens !== null, ({ model, ...measure }, settled) => {
      if (model) tracker.noteModel(model);
      preCompact?.noteWindow(measure.window);
      if (settled) cb.autoCompactMeasured?.(measure);
    });
    ultracodeNotice = createUltracodeNotice(q, params, (message) => cb.emit({ type: "notice", message }));
    // 作業中の発言の足し方と、裏の作業の止め方と、止めて始めた MCP の起動の仕方と、MCP のつなぎ直し方を Runner に渡す
    cb.control?.({
      tell: push,
      stopTask: (taskId) => q.stopTask(taskId),
      startMcps: mcpStarter(q, params.cwd, env, refreshMcps),
      reconnectMcp: (name) => mcpStatus?.reconnect(name),
    });
    // 思考の時間を測る（流れてくる途中経過で始まりと終わりを見る）
    const messageState = createMessageState();
    // 裏で動いている作業と、メインの返答が終わったか（変わったときだけ知らせる）
    const trackBackground = createBackgroundTracker();
    const trackWorkflow = createWorkflowTracker();
    for await (const msg of q) {
      // 1 件の処理に名前を付けて詰まりの見張りに知らせる（system/stallWatch.ts）
      const handleStart = syncStart();
      if (msg.type === "system" && msg.subtype === "init") {
        refreshMcps();
        compactMeasure.refresh("init");
        ultracodeNotice.start();
      }
      if (msg.type === "system" && msg.subtype === "compact_boundary") compactMeasure.refresh(msg.compact_metadata.trigger === "manual" ? "manual_compact" : "auto_compact");
      if (msg.type === "assistant" && msg.parent_tool_use_id === null) compactMeasure.noteReply(msg.message.id);
      const notes = tracker.note(msg);
      if (notes.retry !== undefined) cb.retry?.(notes.retry);
      if (notes.overage !== undefined) cb.spending?.({ in_use: notes.overage });
      commandOutput.handle(msg);
      emitSdkMessage(msg, cb, messageState);
      const background = trackBackground(msg);
      if (background) cb.background?.(background);
      const workflow = trackWorkflow(msg);
      if (workflow) cb.workflow?.(workflow);
      // Claude Code の手が空き、裏の作業もなくなった: 入力を閉じて終わらせる（足した発言がまだ渡っていなければ閉じない。turnOver.ts）
      turnOver.note(msg, background);
      // 圧縮前指示の合図のあと、裏の作業の終わりだけを待って止まっていたら、背中を押して圧縮を走らせる（preCompact.ts）
      preCompact?.noteWaiting(turnOver.waitingOnBackground());
      if (notes.reply) preCompact?.noteReply(notes.reply.tokens, notes.reply.text);
      if (notes.compacted !== undefined) preCompact?.noteCompacted(notes.compacted);
      if (notes.context !== undefined) cb.context?.(notes.context);
      noteSyncSince(handleStart, () => `provider:claude:${msg.type}`);
    }
  } catch (e) {
    return tracker.result({ aborted: signal.aborted, thrown: e });
  } finally {
    signal.removeEventListener("abort", onAbort);
    turnOver.stop();
    preCompact?.stop();
    input.close(true);
    cb.control?.(null);
    mcpStatus?.stop();
    compactMeasure?.stop();
    ultracodeNotice?.stop();
    commandOutput.stopAll();
    spawnNotes.release();
  }

  const aborted = signal.aborted;
  // ファストモードを指定したのに使われなかった場合は、理由をチャットに残す
  const notice = aborted ? null : tracker.fastModeNotice(params.fastMode);
  if (notice) cb.emit({ type: "notice", message: notice });
  return tracker.result({ aborted });
}
