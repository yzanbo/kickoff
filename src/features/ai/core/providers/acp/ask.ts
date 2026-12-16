// ACP の 1 回だけ問い合わせ（ask。モデル一覧対応エージェントではモデル・考える深さの切り替えに対応する。provider.ts から分離）
import os from "node:os";
import { withTimeout } from "@shared/foundation/time";
import type { AskOptions } from "@/features/ai/core/providers/types";
import { ASK_TIMEOUT_MS } from "@/features/ai/core/providers/shared/turnLifecycle";
import type { ContentBlock, SessionConfigOption } from "./protocol";
import type { AcpProviderSpec } from "./spec";
import { runAcpTempSession, type AcpTempSessionDeps } from "./tempSession";
import { applySessionOptions } from "./turnSetup";
import { createUnaskedWatch, unaskedToolMessage } from "./unasked";

export interface AskAcpDeps extends AcpTempSessionDeps {
  spec: Pick<AcpProviderSpec, "models" | "savedRulesProblem" | "unaskedExemptDirs" | "askFailure">;
  baseEnv: Record<string, string | undefined>;
}

/**
 * ツールを使わずに 1 回だけ聞く: 一時フォルダの新しい会話で、返答の文を返す。
 * spec.models が有効（Gemini 等）で modelId・effort が指定されたときは session/prompt の前に configOptions を切り替える。
 * モデル一覧非対応の AI（Cursor）では既定モデル・既定の深さのまま聞く
 */
export async function askAcp(deps: AskAcpDeps, prompt: string, options?: AskOptions): Promise<string> {
  // 実行と同じく、聞かずに動かす規則があれば聞かず、頼みなしに動いたら止める（頼みはすべて断るので、動いたものは規則で通ったもの）
  const rules = deps.spec.savedRulesProblem?.();
  if (rules) throw new Error(rules);
  const watch = deps.spec.unaskedExemptDirs ? createUnaskedWatch({ cwd: os.tmpdir(), exemptDirs: deps.spec.unaskedExemptDirs(deps.baseEnv) }) : null;
  let unasked: string | null = null;
  let found!: () => void;
  const halted = new Promise<void>((resolve) => (found = resolve));
  let text = "";
  let latestOptions: SessionConfigOption[] = [];
  let updateSeq = 0;

  await runAcpTempSession(
    deps,
    (update) => {
      if (update.sessionUpdate === "config_option_update") {
        const opts = (update as { configOptions?: unknown }).configOptions;
        if (Array.isArray(opts)) {
          latestOptions = opts as SessionConfigOption[];
          updateSeq++;
        }
        return;
      }
      const what = unasked ? null : watch?.observe(update);
      if (what) {
        unasked = unaskedToolMessage(deps.label, what);
        found();
      }
      if (update.sessionUpdate !== "agent_message_chunk") return;
      const c = (update as { content: ContentBlock }).content;
      if (c.type === "text" && typeof c.text === "string") text += c.text;
    },
    async (rpc, sessionId, session) => {
      latestOptions = session.configOptions ?? [];
      const model = options?.modelId ?? null;
      const effort = options?.effort ?? null;
      if (deps.spec.models && (model !== null || effort !== null)) {
        await applySessionOptions({
          rpc,
          sessionId,
          initialOptions: latestOptions,
          getOptions: () => latestOptions,
          getUpdateSeq: () => updateSeq,
          params: { model, effort },
          catalog: deps.catalog ?? undefined,
        });
      }
      const answered = withTimeout(rpc.request("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] }), ASK_TIMEOUT_MS, `${deps.label} が時間内に答えませんでした`);
      answered.catch(() => {}); // 止めたあとの失敗は待たない
      await Promise.race([answered, halted]);
      if (unasked) rpc.notify("session/cancel", { sessionId });
    },
  );
  if (unasked) throw new Error(unasked);
  const answer = text.trim();
  // 利用上限などの知らせは stopReason: end_turn の普通の答えの文で届くので、文の形で見分けて失敗にする（答えとして使わない）
  const failure = deps.spec.askFailure?.(answer);
  if (failure) throw new Error(`${deps.label} が答えられませんでした（${failure}）`);
  return answer;
}
