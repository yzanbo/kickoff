import path from "node:path";
import { asRecord } from "@shared/foundation/record";
import { PLAN_MODE_DECLINED } from "@/features/ai/core/permissionMode";
import { realPathLoose } from "@/foundation/core/system/paths";
import type { GateAsk, GateCall, GateOutcome, ToolGate } from "@/features/ai/core/providers/types";
import type { ToolEndpoint } from "@/foundation/core/aiTools/host";
import type { PermissionMode } from "@shared/settings/types";
import type { PermissionOptionKind, RequestPermissionRequest, RequestPermissionResponse, ToolCall } from "./protocol";
import { seatbeltProtected, seatbeltWritable, type SeatbeltPolicy } from "./sandbox";
import { callAsTools, commandOf, mcpToolOf, pathsOf } from "./updates";

/**
 * ACP の権限の頼み（session/request_permission）に答える。
 * エージェントは「毎回聞く」モードで動かし（config.ts の modeFor）、聞かれたツールに Kickoff の守りの門（params.gate）を当てる:
 * 断る守り → reject / 聞く守り（Docker・作業場所の外）→ 権限モードによらず承認カード / 何もなし → 権限モード（Codex・Copilot と同じ門）。
 * 読む・探す・取ってくるは、守り（自分の保存先・見せない DB）が断るときのほかは聞かずに通す（Claude Code と同じ）。
 * まるごと砂場で包んだ実行（sandbox）では、書ける場所の外と守る置き場（3 つの AI の設定の置き場・git のフックと設定・CLI 自身の置き場の中の CLI の設定）へのファイルの変更は
 * 承認しても書けない（CLI が砂場の中で自分で書く）ので、権限モードによらず、カードを出さずに理由を添えて断る。
 * 計画モードのコマンドは、包んだ砂場が作業場所に書かせないので、断る守りのほかは通す（Codex の読むだけの砂場と同じ）。
 * ACP の答えには理由の欄がないので、断った理由は denied で受け取り、turn.ts がいまの指示が終わったあとに次の指示として伝える
 */

export interface PermissionDeps {
  gate: ToolGate;
  signal: AbortSignal;
  tools: ToolEndpoint[];
  /** 断った理由（AI に伝える文） */
  denied(note: string): void;
  /** 作業フォルダ（頼みの相対パスを解く） */
  cwd: string;
  permissionMode: PermissionMode;
  /** まるごと包んだ砂場の決まり（包んでいなければ null） */
  sandbox: SeatbeltPolicy | null;
  /**
   * 「このセッションの間は許す」を Kickoff で覚えた呼び出しの印（この実行の間）。null ならエージェントに覚えさせる（allow_always を返す）。
   * 覚えるのは権限モードの答えだけで、守りはいつも当てる
   */
  remembered: Set<string> | null;
  /** 承認カードとツールを紐づける ID（サブエージェントは正規化済みの `<子会話ID>:<呼び出しID>`、省けば call.toolCallId） */
  toolUseId?: string;
  /** サブエージェントからの依頼なら、そのサブエージェントの会話 ID */
  agentId?: string;
}

const READ_KINDS = new Set(["read", "search", "fetch", "think", "switch_mode"]);

/** 包んだ砂場の外へのファイルの変更を断るときに AI に伝える文 */
export const SANDBOX_WRITE_DECLINED =
  "Kickoff の砂場の外なので書けません（このチャットの AI はコマンドもファイルのツールも Kickoff の砂場の中で動き、承認しても書けるのは作業フォルダ・ノートフォルダ・一時フォルダなどだけです）。このファイルを変える必要があるときは、自分で書かずに、変えたい中身と理由を利用者に示して頼んでください";

/** 包んだ砂場の中の守る置き場（CLI の設定も）へのファイルの変更を断るときに AI に伝える文 */
export const PROTECTED_PLACE_DECLINED =
  "AI の設定・git のフックなどを守る場所（.claude・.mcp.json・.codex・.agents・.gemini・git のフックと設定・このチャットの AI を動かす CLI の権限の規則やフックなどの設定）なので書けません（書くと次の会話から Kickoff の砂場や守りの外で動く設定になりうるため、このチャットの AI は承認しても書けません）。この設定を変える必要があるときは、自分で書かずに、変えたい中身と理由を利用者に示して頼んでください";

/**
 * 結果の種類に合う選択肢を選ぶ（通す: このセッションの間なら allow_always → allow_once。断る: reject_once → reject_always）。
 * onceOnly なら allow_always を選ばない（覚えるのは Kickoff）
 */
export function optionFor(request: RequestPermissionRequest, outcome: GateOutcome, onceOnly = false): RequestPermissionResponse {
  const allowOrder: PermissionOptionKind[] = onceOnly ? ["allow_once"] : outcome.allow && outcome.forSession ? ["allow_always", "allow_once"] : ["allow_once", "allow_always"];
  const order = outcome.allow ? allowOrder : (["reject_once", "reject_always"] as PermissionOptionKind[]);
  for (const kind of order) {
    const option = request.options.find((o) => o.kind === kind);
    if (option) return { outcome: { outcome: "selected", optionId: option.optionId } };
  }
  // 合う選択肢がなければ、通すときも取り消し（cancelled）にはせず断る側に倒す
  const reject = request.options.find((o) => o.kind.startsWith("reject"));
  return reject ? { outcome: { outcome: "selected", optionId: reject.optionId } } : { outcome: { outcome: "cancelled" } };
}

const what = (call: ToolCall) => `「${(call.title ?? call.name ?? call.kind ?? "ツール").slice(0, 200)}」`;

/** 権限モードの答え（Kickoff が覚えた呼び出しは聞き直さない。「このセッションの間は許す」を選ばれたら覚える） */
async function byMode(deps: PermissionDeps, key: string, kind: "command" | "edit", call: GateCall, ask: GateAsk): Promise<GateOutcome> {
  if (deps.remembered?.has(key)) return { allow: true };
  const outcome = await deps.gate.byMode(kind, call, ask);
  if (outcome.allow && outcome.forSession) deps.remembered?.add(key);
  return outcome;
}

const askOf = (deps: PermissionDeps, call: ToolCall, extra: Partial<GateAsk> = {}): GateAsk => ({
  toolUseId: deps.toolUseId ?? call.toolCallId,
  ...(deps.agentId ? { agentId: deps.agentId } : {}),
  ...extra,
});

/** ファイルの変更: 断る守り → 包んだ砂場で書けない場所（外・守る置き場）は断る → 聞く守り（作業場所の外など）→ 権限モード */
async function decideWrite(deps: PermissionDeps, call: ToolCall, shown: GateCall): Promise<GateOutcome> {
  const paths = pathsOf(call);
  const ask = askOf(deps, call);
  // 変えるファイルが分からなければ通さない（守りを当てられないため）
  if (paths.length === 0) return { allow: false, reason: "変えるファイルが分からないため、Kickoff の守りを当てられませんでした" };
  for (const target of paths) {
    const denied = await deps.gate.deny({ name: "Write", input: { file_path: target } });
    if (denied) return denied;
  }
  const { sandbox } = deps;
  const blocked = sandbox ? paths.map((p) => realPathLoose(path.resolve(deps.cwd, p))).filter((target) => !seatbeltWritable(sandbox, target)) : [];
  if (sandbox && blocked.length > 0) {
    if (deps.permissionMode === "plan") return { allow: false, reason: PLAN_MODE_DECLINED };
    return { allow: false, reason: blocked.some((target) => seatbeltProtected(sandbox, target)) ? PROTECTED_PLACE_DECLINED : SANDBOX_WRITE_DECLINED };
  }
  const guarded = await deps.gate.guardWrites(paths, ask);
  if (guarded && !guarded.allow) return guarded;
  return guarded ? { allow: true } : byMode(deps, `edit:${paths.join("\n")}`, "edit", shown, ask);
}

/** 頼まれたツールを守りと権限モードで決める */
async function decide(deps: PermissionDeps, call: ToolCall): Promise<GateOutcome> {
  const servers = deps.tools.map((t) => t.name);
  const shown = callAsTools(call, servers)[0] ?? { name: "Tool", input: {} };
  const id = call.toolCallId;
  const ask = askOf(deps, call);
  const { gate } = deps;
  // コアの MCP サーバーのツール（承認と断りはツールの中で行うもの・読むだけのものは聞かずに使わせる。ほかは Claude・Codex と同じく権限モード）
  const mcp = mcpToolOf(call, servers);
  if (mcp) {
    const endpoint = deps.tools.find((t) => t.name === mcp.server);
    if (endpoint?.autoAllow.includes(mcp.tool)) return { allow: true };
    return byMode(deps, `mcp:${mcp.server}/${mcp.tool}`, "command", shown, ask);
  }
  // 外部 MCP は砂場で包んだシェルとは実行先が異なる。承認を覚えるときも呼び先ごとに分ける。
  if (call.name === "call_mcp_tool") {
    const { ServerName: server, ToolName: tool } = asRecord(call.rawInput);
    if (typeof server === "string" && typeof tool === "string") {
      const key = `other:mcp:${JSON.stringify([server, tool])}`;
      // 入力の description とは別に、ラッパーから得た呼び先をカードの見出しへ渡す。
      return byMode(deps, key, "command", shown, askOf(deps, call, { title: `MCP ${server} / ${tool}` }));
    }
    return byMode(deps, `other:mcp:${id}`, "command", shown, ask);
  }
  if (call.kind === "execute") {
    const command = commandOf(call);
    const bash = { name: "Bash", input: { command } };
    const guarded = await gate.guard(bash, ask);
    if (guarded) return guarded;
    if (deps.sandbox && deps.permissionMode === "plan") return { allow: true };
    return byMode(deps, `execute:${command}`, "command", bash, ask);
  }
  if (call.kind && READ_KINDS.has(call.kind)) {
    for (const target of pathsOf(call)) {
      const guarded = await gate.guardRead(target, ask);
      if (guarded && !guarded.allow) return guarded;
    }
    return { allow: true };
  }
  if (call.kind === "edit" || call.kind === "delete" || call.kind === "move") return decideWrite(deps, call, shown);
  // 種類の分からないツールは、コマンドと同じく権限モードに任せる
  return byMode(deps, `other:${call.title ?? call.name ?? ""}`, "command", shown, ask);
}

/** 答えが断る選択肢か（止めた cancelled は断ったに数えない） */
export function isRejection(request: RequestPermissionRequest, response: RequestPermissionResponse): boolean {
  const { outcome } = response;
  return outcome.outcome === "selected" && Boolean(request.options.find((o) => o.optionId === outcome.optionId)?.kind.startsWith("reject"));
}

/** 権限の頼みへの答え（止めたら cancelled。断ったら理由を denied に渡す） */
export async function answerPermission(deps: PermissionDeps, request: RequestPermissionRequest): Promise<RequestPermissionResponse> {
  if (deps.signal.aborted) return { outcome: { outcome: "cancelled" } };
  const outcome = await decide(deps, request.toolCall);
  if (deps.signal.aborted) return { outcome: { outcome: "cancelled" } };
  if (!outcome.allow && outcome.reason !== PLAN_MODE_DECLINED) deps.denied(deps.gate.note(what(request.toolCall), outcome.reason));
  return optionFor(request, outcome, deps.remembered !== null);
}
