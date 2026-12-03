// 動かし方のバッジ（AI・モデル・推論の深さ・権限モード・ファスト）の決め方。子チャットのカード・孫の行・サブエージェントのカード・スマホで同じバッジを出す。
// 分からない項目は推測で埋めない（出さずに、乗せたときの文で「分からない」と言う）
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import type { ModelOption } from "@shared/ai/types";
import { EFFORT_LABELS, EFFORT_LEVELS, PERMISSION_LABELS, PERMISSION_MODES, type EffortLevel, type PermissionMode, type ProviderId } from "@shared/settings/types";

/** バッジの項目（並びはこの順。fast はオンのときだけ出す） */
export const RUN_SPEC_KEYS = ["provider", "model", "effort", "mode", "fast"] as const;
export type RunSpecKey = (typeof RUN_SPEC_KEYS)[number];

/**
 * 1 回の作業の推論の深さ（記録 effort から @shared/chat/turnEffort が読む）。actual: AI が知らせた実際の値（まだ届いていなければ null）/
 * planned: 作業の始めに残した、送ったときの値（「指定しない」で既定も分からなければ null）
 */
export interface TurnEffort {
  actual: string | null;
  planned: string | null;
}

/**
 * 推論の深さ。level: 出す値（AI が知らせた値は Kickoff の一覧にないもの = Codex の minimal なども そのまま）。
 * source: actual = 実際に動いている値 / planned = 実際の値がまだ届いていない作業の、送ったときの値（予定）/ なし = 実際の値を知らせない AI の、選んだ値。
 * planned: actual のとき、その作業の予定の値（違えば目立たせる。分からなければ null）
 */
export interface RunSpecEffort {
  level: string;
  preset: boolean;
  source?: "actual" | "planned";
  planned?: string | null;
}

/**
 * 動かし方（バッジに出すもとの値）。preset: 指定がなく既定の値（モデル・深さ）／親から受け継いだ値（サブエージェントのモード）。
 * null は分からない（記録にない）。noEffort: その AI・モデルには推論の深さがない（分からないのではなく、出すものがない）
 */
export interface RunSpec {
  provider: ProviderId;
  model: { label: string; preset: boolean } | null;
  effort: RunSpecEffort | null;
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

/**
 * バッジの 1 項目（text: バッジに出す文。provider は画面では AI の印で出す。differs: 親と違う = 太字で目立たせる。
 * planned: 実際の値がまだ届いていない予定の値 = 薄く出す / changed: 実際の値が予定と違う = 太字で目立たせる）
 */
export interface RunSpecItem {
  key: RunSpecKey;
  text: string;
  differs: boolean;
  planned?: true;
  changed?: true;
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
 * 実際の値と予定からの深さ（作業の深さ turn があるとき = 実際の値を知らせる AI）。実際の値が届いていればそれ、なければ予定
 * （予定の記録が分からなければ、選んだ値・一覧の既定 guess を予定とみなす）。どれもなければ null
 */
function turnEffortOf(turn: TurnEffort, guess: EffortLevel | null, option: ModelOption | undefined): RunSpecEffort | null {
  if (turn.actual !== null) return { level: turn.actual, preset: false, source: "actual", planned: turn.planned };
  const planned = turn.planned ?? guess;
  if (planned === null) return null;
  return { level: isEffort(planned) ? effectiveEffort(planned, option) : planned, preset: false, source: "planned" };
}

/**
 * チャットの動かし方。モデル・深さは、選んだ値がなければ（既定）実際に動いた値（runtime = セッションの始まりで AI が知らせたもの）・
 * 一覧の既定を出して preset にする。どれも分からなければ null。turn: いちばん新しい作業の深さ（実際の値を知らせる AI。@shared/chat/turnEffort）があれば、深さはそれで決める
 */
export function chatRunSpec(chat: RunSpecSource, runtime: { model: string | null; effort: string | null } | null, models: readonly ModelOption[], turn: TurnEffort | null = null): RunSpec {
  const fallback = chat.model === null ? (runtime?.model ?? models.find((m) => m.is_default)?.value ?? null) : null;
  const value = chat.model ?? fallback;
  const option = value === null ? undefined : findModel(models, value);
  const noEffort = option !== undefined && option.efforts.length === 0;
  const level = chat.effort ?? (isEffort(runtime?.effort) ? runtime.effort : isEffort(option?.default_effort) ? option.default_effort : null);
  const effort = turn ? turnEffortOf(turn, level, option) : level === null ? null : { level: effectiveEffort(level, option), preset: chat.effort === null };
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: chat.model === null },
    effort: noEffort ? null : effort,
    ...(noEffort ? { noEffort: true } : {}),
    mode: { mode: chat.permission_mode, preset: false },
    fast: chat.fast_mode && providerCan(chat.provider, "fast_mode"),
  };
}

/**
 * サブエージェントの動かし方。AI とモードは起動したチャットのもの（モードは受け継ぐので preset）。モデルは実際に動いたもの（runModel）、
 * なければ起動のときの指定（model）。深さは実際に動いている値（runEffort）、まだ届いていなければ予定 = 起動のときの指定（effort）、
 * 指定がなければ起動したエージェントの深さ（parentEffort。subagentEffort.ts）。どれも分からなければ出さない
 */
export function subagentRunSpec(
  entry: { model?: string; runModel?: string; effort?: string; runEffort?: string; parentEffort?: string },
  chat: Pick<RunSpecSource, "provider" | "permission_mode">,
  models: readonly ModelOption[],
): RunSpec {
  const value = entry.runModel ?? entry.model ?? null;
  const option = value === null ? undefined : findModel(models, value);
  const planned = entry.effort ?? entry.parentEffort ?? null;
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: false },
    effort: turnEffortOf({ actual: entry.runEffort ?? null, planned }, null, option),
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
  if (key === "effort") return spec.effort ? effortLabel(spec.effort.level) : null;
  if (key === "mode") return spec.mode ? PERMISSION_LABELS[spec.mode.mode] : null;
  return spec.fast ? "Fast" : null;
}

/** 親と違うか（どちらかが分からなければ違うとは言わない） */
function differs(spec: RunSpec, parent: RunSpec | null, key: RunSpecKey): boolean {
  if (!parent) return false;
  const [own, theirs] = [valueOf(spec, key), valueOf(parent, key)];
  return own !== null && theirs !== null && own !== theirs;
}

/** 深さの表示名（Kickoff の一覧にない値 = AI が知らせた minimal などは、そのまま） */
const effortLabel = (level: string) => (isEffort(level) ? EFFORT_LABELS[level] : level);

/** 実際の値が、その作業の予定と違うか（予定が分からなければ違うとは言わない） */
const effortChanged = (effort: RunSpecEffort | null) => effort?.source === "actual" && effort.planned != null && effort.planned !== effort.level;

/** バッジに並べる項目（分かるものだけ。親 parent と違うものに differs。親がない・比べないなら null） */
export function runSpecItems(spec: RunSpec, parent: RunSpec | null): RunSpecItem[] {
  return RUN_SPEC_KEYS.flatMap((key): RunSpecItem[] => {
    const text = textOf(spec, key);
    if (text === null) return [];
    const item: RunSpecItem = { key, text, differs: differs(spec, parent, key) };
    if (key === "effort" && spec.effort?.source === "planned") item.planned = true;
    if (key === "effort" && effortChanged(spec.effort)) item.changed = true;
    return [item];
  });
}

/** 予定の深さに添える説明（乗せたときの文。実際の値には何も添えない。作業中の行も同じ文） */
export const PLANNED_EFFORT_NOTE = "（予定。送ったときの値で、まだ実際の値が届いていません）";

const UNKNOWN = "分からない（記録にない）";
const TIP_HEADS: Record<Exclude<RunSpecKey, "fast">, string> = { provider: "AI", model: "モデル", effort: "推論の深さ", mode: "モード" };

/** 乗せたときの文の 1 行（既定の値には「既定」、予定の深さには説明、親と違う項目には親の値、分からない項目は「分からない」） */
export function runSpecTipLine(spec: RunSpec, parent: RunSpec | null, key: Exclude<RunSpecKey, "fast">): string {
  const presetNote = () => {
    if (key === "model" && spec.model?.preset) return "（既定）";
    if (key === "effort" && spec.effort?.source === "planned") return PLANNED_EFFORT_NOTE;
    if (key === "effort" && spec.effort?.preset) return "（既定）";
    if (key === "mode" && spec.mode?.preset) return "（親と同じ）";
    return "";
  };
  const parentNote = () => (parent && differs(spec, parent, key) ? `（親は ${textOf(parent, key) ?? "オフ"}）` : "");
  const text = textOf(spec, key);
  return `${TIP_HEADS[key]}: ${text === null ? UNKNOWN : `${text}${presetNote()}${parentNote()}`}`;
}

/** 乗せたときの文（全部を文字で 1 行ずつ。runSpecTipLine） */
export function runSpecTip(spec: RunSpec, parent: RunSpec | null): string {
  const lines = (["provider", "model", "effort", "mode"] as const).flatMap((key) => (key === "effort" && spec.noEffort ? [] : [runSpecTipLine(spec, parent, key)]));
  // ファストは、できる AI のときだけ言う
  if (providerCan(spec.provider, "fast_mode")) lines.push(`Fast: ${spec.fast ? "オン" : "オフ"}${parent && differs(spec, parent, "fast") ? `（親は ${parent.fast ? "オン" : "オフ"}）` : ""}`);
  return lines.join("\n");
}
