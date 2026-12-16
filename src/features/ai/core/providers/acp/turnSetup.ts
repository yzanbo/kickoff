import fs from "node:fs/promises";
import type { ProviderTurnParams, ProviderTurnResult, TurnImage } from "@/features/ai/core/providers/types";
import type { StdioRpc } from "@/features/ai/core/providers/stdioRpc";
import type { AcpCatalog } from "./catalog";
import { configChoiceFor, currentChoice, effortSent } from "./config";
import type { SessionConfigOption, SetConfigOptionResponse, StopReason } from "./protocol";

/** 指示の終わりの理由を Kickoff の結果にする */
export function stopResult(
  stop: StopReason,
  sessionId: string,
  state: { lastText: string; usage: { used: number; size: number } | null; costUsd: number | undefined },
): ProviderTurnResult {
  const context = state.usage ? { context: { tokens: state.usage.used, window: state.usage.size } } : {};
  const cost = state.costUsd !== undefined ? { costUsd: state.costUsd } : {};
  if (stop === "cancelled") return { status: "cancelled", sessionId, ...context, ...cost };
  if (stop === "refusal") return { status: "failed", sessionId, error: "AI が続けるのを断りました", ...context, ...cost };
  return { status: "completed", sessionId, result: state.lastText, ...context, ...cost };
}

/** 指示と一緒に渡す画像の大きさの上限（1 枚。base64 にして JSON-RPC の 1 行に載せるため。超えたものは指示に書き添えたパスで読ませる） */
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;

/** 添えた画像の中身（base64。読めない・上限を超えるものは除く） */
export async function inlineImages(images: TurnImage[]): Promise<{ data: string; mimeType: string }[]> {
  const inlined: { data: string; mimeType: string }[] = [];
  for (const image of images) {
    const size = await fs.stat(image.path).then((s) => s.size, () => null);
    if (size === null || size > MAX_INLINE_IMAGE_BYTES) continue;
    const data = await fs.readFile(image.path).catch(() => null);
    if (data) inlined.push({ data: data.toString("base64"), mimeType: image.mimeType });
  }
  return inlined;
}

export interface AppliedSessionOptions {
  currentOptions: SessionConfigOption[];
  appliedModel: string | null;
  appliedEffort: string | null;
}

/** モデルを先に切り替え、その応答（または config_option_update）で更新された選択肢に対して考える深さを送る */
export async function applySessionOptions(opts: {
  rpc: StdioRpc;
  sessionId: string;
  initialOptions: SessionConfigOption[];
  getOptions: () => SessionConfigOption[];
  getUpdateSeq: () => number;
  params: Pick<ProviderTurnParams, "model" | "effort">;
  catalog?: Pick<AcpCatalog, "noteConfigUpdate">;
}): Promise<AppliedSessionOptions> {
  let currentOptions = opts.initialOptions;
  const modelChoice = configChoiceFor(currentOptions, "model", opts.params.model);
  let modelStale = false;
  if (modelChoice) {
    const seqBefore = opts.getUpdateSeq();
    const res = await opts.rpc.request<SetConfigOptionResponse>("session/set_config_option", { sessionId: opts.sessionId, ...modelChoice }).catch(() => null);
    if (res?.configOptions && res.configOptions.length > 0) {
      currentOptions = res.configOptions;
      opts.catalog?.noteConfigUpdate(currentOptions, modelChoice.value);
    } else if (res !== null && opts.getUpdateSeq() === seqBefore) {
      // 切替成功にもかかわらず新しい選択肢も更新通知も来なかったため、旧モデルの選択肢を誤って出さない
      modelStale = true;
    } else if (opts.getUpdateSeq() > seqBefore) {
      currentOptions = opts.getOptions();
    }
  }
  const effortChoice = modelStale ? null : configChoiceFor(currentOptions, "thought_level", opts.params.effort);
  // 深さを送れなければ、エージェントのいまの値のまま。応答または config_option_update に新しい選択肢が返れば CLI の適用値を優先する
  let effortSet = true;
  let effortUpdated = false;
  if (effortChoice) {
    const seqBefore = opts.getUpdateSeq();
    const res = await opts.rpc.request<SetConfigOptionResponse>("session/set_config_option", { sessionId: opts.sessionId, ...effortChoice }).catch(() => null);
    if (res === null) effortSet = false;
    else if (res.configOptions && res.configOptions.length > 0) {
      currentOptions = res.configOptions;
      effortUpdated = true;
    } else if (opts.getUpdateSeq() > seqBefore) {
      currentOptions = opts.getOptions();
      effortUpdated = true;
    }
  }
  const appliedModel = modelStale ? null : currentChoice(currentOptions, "model");
  const appliedEffort = modelStale
    ? null
    : effortChoice && effortSet && !effortUpdated
      ? effortSent(currentOptions, opts.params.effort)
      : currentChoice(currentOptions, "thought_level");
  return { currentOptions, appliedModel, appliedEffort };
}
