// 動かし方のバッジ（AI・モデル・推論の深さ・権限モード・ファスト）の決め方。子チャットのカード・孫の行・サブエージェントのカード・スマホで同じバッジを出す。
// 分からない項目は推測で埋めない（出さずに、乗せたときの文で「分からない」と言う）
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import type { ModelOption } from "@shared/ai/types";
import { EFFORT_LABELS, EFFORT_LEVELS, PERMISSION_LABELS, PERMISSION_MODES, type EffortLevel, type PermissionMode, type ProviderId } from "@shared/settings/types";

/** バッジの項目（並びはこの順。fast はオンのときだけ出す） */
export const RUN_SPEC_KEYS = ["provider", "model", "effort", "mode", "fast"] as const;
export type RunSpecKey = (typeof RUN_SPEC_KEYS)[number];

/**
 * 動かし方（バッジに出すもとの値）。preset: 指定がなく既定の値（モデル・深さ）／親から受け継いだ値（サブエージェントのモード）。
 * null は分からない（記録にない）。noEffort: その AI・モデルには推論の深さがない（分からないのではなく、出すものがない）
 */
export interface RunSpec {
  provider: ProviderId;
  model: { label: string; preset: boolean } | null;
  effort: { level: EffortLevel; preset: boolean } | null;
  noEffort?: boolean;
  mode: { mode: PermissionMode; preset: boolean } | null;
  fast: boolean;
}

/** バッジのもとになる、チャットの選択（Chat の同じ名前の項目。取り決めの層の順で、ここからチャットの型は読まない） */
export interface RunSpecSource {
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
  permission_mode: PermissionMode;
  fast_mode: boolean;
}

/** バッジの 1 項目（text: バッジに出す文。provider は画面では AI の印で出す。differs: 親と違う = 太字で目立たせる） */
export interface RunSpecItem {
  key: RunSpecKey;
  text: string;
  differs: boolean;
}

const isEffort = (v: unknown): v is EffortLevel => typeof v === "string" && (EFFORT_LEVELS as readonly string[]).includes(v);
const isMode = (v: unknown): v is PermissionMode => typeof v === "string" && (PERMISSION_MODES as readonly string[]).includes(v);

/** モデルの一覧から、その値（選んだ値・別名・AI が知らせた ID。日付付きの ID も）のモデルを探す */
export function findModel(models: readonly ModelOption[], value: string): ModelOption | undefined {
  return models.find((m) => m.value === value) ?? models.find((m) => m.resolved_model !== undefined && (value === m.resolved_model || value.startsWith(`${m.resolved_model}-`)));
}

/** 実際に動く深さ: そのモデルで選べない深さ（Max のないモデルの Max など）は、選べる中のいちばん深いものに寄せる。モデルが分からなければそのまま */
function effectiveEffort(level: EffortLevel, model: ModelOption | undefined): EffortLevel {
  if (!model || model.efforts.length === 0 || model.efforts.includes(level)) return level;
  const upTo = EFFORT_LEVELS.slice(0, EFFORT_LEVELS.indexOf(level) + 1).filter((l) => model.efforts.includes(l));
  return upTo.at(-1) ?? model.efforts[0];
}

/**
 * チャットの動かし方。モデル・深さは、選んだ値がなければ（既定）実際に動いた値（runtime = セッションの始まりで AI が知らせたもの）・
 * 一覧の既定を出して preset にする。どれも分からなければ null
 */
export function chatRunSpec(chat: RunSpecSource, runtime: { model: string | null; effort: string | null } | null, models: readonly ModelOption[]): RunSpec {
  const fallback = chat.model === null ? (runtime?.model ?? models.find((m) => m.is_default)?.value ?? null) : null;
  const value = chat.model ?? fallback;
  const option = value === null ? undefined : findModel(models, value);
  const noEffort = option !== undefined && option.efforts.length === 0;
  const level = chat.effort ?? (isEffort(runtime?.effort) ? runtime.effort : isEffort(option?.default_effort) ? option.default_effort : null);
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: chat.model === null },
    effort: noEffort || level === null ? null : { level: effectiveEffort(level, option), preset: chat.effort === null },
    ...(noEffort ? { noEffort: true } : {}),
    mode: { mode: chat.permission_mode, preset: false },
    fast: chat.fast_mode && providerCan(chat.provider, "fast_mode"),
  };
}

/**
 * サブエージェントの動かし方。AI とモードは起動したチャットのもの（モードは受け継ぐので preset）。モデルは実際に動いたもの（runModel）、
 * なければ起動のときの指定（model）。深さは指定があるときだけ（指定がなければ分からない）
 */
export function subagentRunSpec(entry: { model?: string; runModel?: string; effort?: string }, chat: Pick<RunSpecSource, "provider" | "permission_mode">, models: readonly ModelOption[]): RunSpec {
  const value = entry.runModel ?? entry.model ?? null;
  const option = value === null ? undefined : findModel(models, value);
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: false },
    effort: isEffort(entry.effort) ? { level: effectiveEffort(entry.effort, option), preset: false } : null,
    mode: isMode(chat.permission_mode) ? { mode: chat.permission_mode, preset: true } : null,
    fast: false,
  };
}

/** 項目ごとの、親と比べる値（分からなければ null = 違うとは言わない） */
function valueOf(spec: RunSpec, key: RunSpecKey): string | null {
  if (key === "provider") return spec.provider;
  if (key === "model") return spec.model?.label ?? null;
  if (key === "effort") return spec.effort?.level ?? null;
  if (key === "mode") return spec.mode?.mode ?? null;
  return String(spec.fast);
}

/** 項目ごとの、バッジに出す文（出すものがなければ null） */
function textOf(spec: RunSpec, key: RunSpecKey): string | null {
  if (key === "provider") return PROVIDERS[spec.provider].label;
  if (key === "model") return spec.model?.label ?? null;
  if (key === "effort") return spec.effort ? EFFORT_LABELS[spec.effort.level] : null;
  if (key === "mode") return spec.mode ? PERMISSION_LABELS[spec.mode.mode] : null;
  return spec.fast ? "Fast" : null;
}

/** 親と違うか（どちらかが分からなければ違うとは言わない） */
function differs(spec: RunSpec, parent: RunSpec | null, key: RunSpecKey): boolean {
  if (!parent) return false;
  const [own, theirs] = [valueOf(spec, key), valueOf(parent, key)];
  return own !== null && theirs !== null && own !== theirs;
}

/** バッジに並べる項目（分かるものだけ。親 parent と違うものに differs。親がない・比べないなら null） */
export function runSpecItems(spec: RunSpec, parent: RunSpec | null): RunSpecItem[] {
  return RUN_SPEC_KEYS.flatMap((key) => {
    const text = textOf(spec, key);
    return text === null ? [] : [{ key, text, differs: differs(spec, parent, key) }];
  });
}

const UNKNOWN = "分からない（記録にない）";
const TIP_HEADS: Record<Exclude<RunSpecKey, "fast">, string> = { provider: "AI", model: "モデル", effort: "エフォート", mode: "モード" };

/** 乗せたときの文（全部を文字で 1 行ずつ。既定の値には「既定」、親と違う項目には親の値、分からない項目は「分からない」） */
export function runSpecTip(spec: RunSpec, parent: RunSpec | null): string {
  const presetNote = (key: RunSpecKey) => {
    if (key === "model" && spec.model?.preset) return "（既定）";
    if (key === "effort" && spec.effort?.preset) return "（既定）";
    if (key === "mode" && spec.mode?.preset) return "（親と同じ）";
    return "";
  };
  const parentNote = (key: RunSpecKey) => (parent && differs(spec, parent, key) ? `（親は ${textOf(parent, key) ?? "オフ"}）` : "");
  const lines = (["provider", "model", "effort", "mode"] as const).flatMap((key) => {
    if (key === "effort" && spec.noEffort) return [];
    const text = textOf(spec, key);
    return [`${TIP_HEADS[key]}: ${text === null ? UNKNOWN : `${text}${presetNote(key)}${parentNote(key)}`}`];
  });
  // ファストは、できる AI のときだけ言う
  if (providerCan(spec.provider, "fast_mode")) lines.push(`Fast: ${spec.fast ? "オン" : "オフ"}${parent && differs(spec, parent, "fast") ? `（親は ${parent.fast ? "オン" : "オフ"}）` : ""}`);
  return lines.join("\n");
}
