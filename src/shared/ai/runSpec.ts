// 動かし方のバッジ（AI・モデル・推論の深さ・権限モード・ファスト・ultracode）の決め方。子チャットのカード・孫の行・サブエージェントのカード・スマホで同じバッジを出す。
// 分からない項目は推測で埋めない（出さずに、乗せたときの文で「分からない」と言う）
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import type { ModelOption } from "@shared/ai/types";
import { effortWithin, isEffortLevel } from "@shared/ai/effort";
import { findModel } from "@shared/ai/models";
import { effectiveUltracode, ultracodeSupportOf } from "@shared/ai/ultracode";
import { EFFORT_LABELS, PERMISSION_LABELS, PERMISSION_MODES, type EffortLevel, type PermissionMode, type ProviderId } from "@shared/settings/types";

/** バッジの項目（並びはこの順。fast と ultracode はオンのときだけ出す） */
export const RUN_SPEC_KEYS = ["provider", "model", "effort", "mode", "fast", "ultracode"] as const;
export type RunSpecKey = (typeof RUN_SPEC_KEYS)[number];
/** オン・オフの項目のほか（乗せたときの文で、分からない・既定を言う項目） */
type RunSpecValueKey = Exclude<RunSpecKey, "fast" | "ultracode">;

/**
 * 1 回の作業の推論の深さ（記録 effort から @shared/chat/turnEffort が読む）。actual: AI が知らせた実際の値（まだ届いていなければ null）/
 * planned: 作業の始めに残した、送ったときの値（「指定しない」で既定も分からなければ null）
 */
export interface TurnEffort {
  actual: string | null;
  planned: string | null;
}

/**
 * 推論の深さ。level: 出す値（AI が知らせた実際の値は、Kickoff の一覧にないもの = Codex の minimal なども そのまま）。
 * planned: 実際の値のときだけある、その作業の予定（送ったときの値。違えば目立たせる。分からなければ null）
 */
export interface RunSpecEffort {
  level: string;
  preset: boolean;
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
  /** 実際の値を知らせる AI で、まだ届いていない（予定の値は出さず、届くまで深さを出さない。「分からない」とも言わない） */
  effortPending?: boolean;
  mode: { mode: PermissionMode; preset: boolean } | null;
  fast: boolean;
  /** null は分からない（サブエージェントは受け継ぐかを知らせない） */
  ultracode: boolean | null;
}

/** バッジのもとになる、チャットの選択（Chat の同じ名前の項目。取り決めの層の順で、ここからチャットの型は読まない） */
export interface RunSpecSource {
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
  permission_mode: PermissionMode;
  fast_mode: boolean;
  ultracode: boolean;
}

/**
 * バッジの 1 項目（text: バッジに出す文。provider は画面では AI の印で出す。differs: 親と違う = 太字で目立たせる。
 * changed: 実際の深さが予定（送ったときの値）と違う = 太字で目立たせる）
 */
export interface RunSpecItem {
  key: RunSpecKey;
  text: string;
  differs: boolean;
  changed?: true;
}

const isMode = (v: unknown): v is PermissionMode => typeof v === "string" && (PERMISSION_MODES as readonly string[]).includes(v);

/** 実際に動く深さ: そのモデルで選べない深さ（Max のないモデルの Max など）は、送るときと同じく寄せる（effortWithin）。モデルが分からなければそのまま */
const effectiveEffort = (level: EffortLevel, model: ModelOption | undefined): EffortLevel => (model ? effortWithin(level, model.efforts) : level);

/** ultracode を効かせる動かし方か（対応していないモデルでは、オンのままでも送らないので出さない） */
const ultracodeOf = (chat: RunSpecSource, model: string | null, models: readonly ModelOption[]): boolean => effectiveUltracode(ultracodeSupportOf(chat.provider, models, model), chat.ultracode);

/** 実際の値を知らせる AI の深さ: 実際の値が届いていればそれ（予定を添える）、まだなら出さない（effortPending） */
function actualEffortOf(actual: string | null, planned: string | null): Pick<RunSpec, "effort" | "effortPending"> {
  return actual !== null ? { effort: { level: actual, preset: false, planned } } : { effort: null, effortPending: true };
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
  const level = chat.effort ?? (isEffortLevel(runtime?.effort) ? runtime.effort : isEffortLevel(option?.default_effort) ? option.default_effort : null);
  const effort = turn ? actualEffortOf(turn.actual, turn.planned) : { effort: level === null ? null : { level: effectiveEffort(level, option), preset: chat.effort === null } };
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: chat.model === null },
    ...(noEffort ? { effort: null, noEffort: true } : effort),
    mode: { mode: chat.permission_mode, preset: false },
    // そのモデルが持たないと分かっていれば出さない（送らないため。Codex は速さの区分 priority のないモデル）
    fast: chat.fast_mode && providerCan(chat.provider, "fast_mode") && option?.supports_fast_mode !== false,
    ultracode: ultracodeOf(chat, value, models),
  };
}

/**
 * 子チャットのカード（親の流れのカード・孫の行・スマホ）の動かし方。
 * モデルと推論の深さは CLI が適用した実行値（runtime・turn）だけを表示し、取得できない項目を次回用の選択値・一覧の既定・親の値で補わない。
 * 作業の終了後や次回用の設定変更後も、次の作業の実行値が届くまでは前回の実行値を保つ（cards.ts の latestTurnRuntime が渡す）
 */
export function childCardRunSpec(
  chat: RunSpecSource,
  runtime: { model: string | null; effort: string | null } | null,
  models: readonly ModelOption[],
  turn: TurnEffort | null = null,
): RunSpec {
  const value = runtime?.model ?? null;
  const option = value === null ? undefined : findModel(models, value);
  const noEffort = option !== undefined && option.efforts.length === 0;
  const actualEffort = turn ? turn.actual : (runtime?.effort ?? null);
  const effort: Pick<RunSpec, "effort" | "effortPending"> =
    actualEffort !== null
      ? { effort: { level: actualEffort, preset: false, ...(turn ? { planned: turn.planned } : {}) } }
      : { effort: null, ...(turn !== null && providerCan(chat.provider, "actual_effort") ? { effortPending: true } : {}) };
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: false },
    ...(noEffort ? { effort: null, noEffort: true } : effort),
    mode: { mode: chat.permission_mode, preset: false },
    fast: chat.fast_mode && providerCan(chat.provider, "fast_mode") && option?.supports_fast_mode !== false,
    // 実行値が届くまでは、選んだモデルで見る
    ultracode: ultracodeOf(chat, value ?? chat.model, models),
  };
}

/**
 * 親との比較に使う親の動かし方。親に確認できた実行値（runtime）があればそれを基準にし（親が次回用の設定を変えても
 * 既存の子チャット・サブエージェントカードの差分表示を反転させない）、まだ実行値がなければ親の選択・既定から求める
 */
export function parentRunSpec(
  parent: RunSpecSource,
  runtime: { model: string | null; initEffort: string | null; effort: TurnEffort | null } | null,
  models: readonly ModelOption[],
): RunSpec {
  if (runtime) return childCardRunSpec(parent, { model: runtime.model, effort: runtime.initEffort }, models, runtime.effort);
  return chatRunSpec(parent, null, models);
}

/**
 * サブエージェントの動かし方。AI とモードは起動したチャットのもの（モードは受け継ぐので preset）。モデルは実際に動いたもの（runModel）、
 * なければ起動のときの指定（model）。深さは実際の値を知らせる AI なら実際に動いている値（runEffort）だけを出し、予定（起動のときの指定 effort、
 * なければ起動したエージェントの深さ parentEffort。subagentEffort.ts）と違えば目立たせる。知らせない AI は指定があるときだけ
 */
export function subagentRunSpec(
  entry: { model?: string; runModel?: string; effort?: string; runEffort?: string; parentEffort?: string },
  chat: Pick<RunSpecSource, "provider" | "permission_mode">,
  models: readonly ModelOption[],
): RunSpec {
  const value = entry.runModel ?? entry.model ?? null;
  const option = value === null ? undefined : findModel(models, value);
  const effort = providerCan(chat.provider, "actual_effort")
    ? actualEffortOf(entry.runEffort ?? null, entry.effort ?? entry.parentEffort ?? null)
    : { effort: isEffortLevel(entry.effort) ? { level: effectiveEffort(entry.effort, option), preset: false } : null };
  return {
    provider: chat.provider,
    model: value === null ? null : { label: option?.label ?? value, preset: false },
    ...effort,
    mode: isMode(chat.permission_mode) ? { mode: chat.permission_mode, preset: true } : null,
    fast: false,
    ultracode: null,
  };
}

/** 項目ごとの、親と比べる値（分からなければ null = 違うとは言わない） */
function valueOf(spec: RunSpec, key: RunSpecKey): string | null {
  if (key === "provider") return spec.provider;
  if (key === "model") return spec.model?.label ?? null;
  if (key === "effort") return spec.effort?.level ?? null;
  if (key === "mode") return spec.mode?.mode ?? null;
  if (key === "ultracode") return spec.ultracode === null ? null : String(spec.ultracode);
  return String(spec.fast);
}

/** 項目ごとの、バッジに出す文（出すものがなければ null） */
function textOf(spec: RunSpec, key: RunSpecKey): string | null {
  if (key === "provider") return PROVIDERS[spec.provider].label;
  if (key === "model") return spec.model?.label ?? null;
  if (key === "effort") return spec.effort ? effortLabel(spec.effort.level) : null;
  if (key === "mode") return spec.mode ? PERMISSION_LABELS[spec.mode.mode] : null;
  if (key === "fast") return spec.fast ? "Fast" : null;
  return spec.ultracode ? "ultracode" : null;
}

/** 親と違うか（どちらかが分からなければ違うとは言わない） */
function differs(spec: RunSpec, parent: RunSpec | null, key: RunSpecKey): boolean {
  if (!parent) return false;
  const [own, theirs] = [valueOf(spec, key), valueOf(parent, key)];
  return own !== null && theirs !== null && own !== theirs;
}

/** 深さの表示名（Kickoff の一覧にない値 = AI が知らせた minimal などは、そのまま） */
const effortLabel = (level: string) => (isEffortLevel(level) ? EFFORT_LABELS[level] : level);

/** 実際の値が、その作業の予定と違うか（予定が分からなければ違うとは言わない） */
const effortChanged = (effort: RunSpecEffort | null) => effort?.planned != null && effort.planned !== effort.level;

/** バッジに並べる項目（分かるものだけ。親 parent と違うものに differs。親がない・比べないなら null） */
export function runSpecItems(spec: RunSpec, parent: RunSpec | null): RunSpecItem[] {
  return RUN_SPEC_KEYS.flatMap((key): RunSpecItem[] => {
    const text = textOf(spec, key);
    if (text === null) return [];
    const item: RunSpecItem = { key, text, differs: differs(spec, parent, key) };
    if (key === "effort" && effortChanged(spec.effort)) item.changed = true;
    return [item];
  });
}


const UNKNOWN = "分からない（記録にない）";
const TIP_HEADS: Record<RunSpecValueKey, string> = { provider: "AI", model: "モデル", effort: "推論の深さ", mode: "モード" };

/** 乗せたときの文の 1 行（既定の値には「既定」、予定の深さには説明、親と違う項目には親の値、分からない項目は「分からない」） */
export function runSpecTipLine(spec: RunSpec, parent: RunSpec | null, key: RunSpecValueKey): string {
  const presetNote = () => {
    if (key === "model" && spec.model?.preset) return "（既定）";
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
  const lines = (["provider", "model", "effort", "mode"] as const).flatMap((key) => (key === "effort" && (spec.noEffort || spec.effortPending) ? [] : [runSpecTipLine(spec, parent, key)]));
  // ファストは、できる AI のときだけ言う
  if (providerCan(spec.provider, "fast_mode")) lines.push(`Fast: ${spec.fast ? "オン" : "オフ"}${parent && differs(spec, parent, "fast") ? `（親は ${parent.fast ? "オン" : "オフ"}）` : ""}`);
  // ultracode は使う人が少ないので、オンのときと、親と違うときだけ言う
  if (spec.ultracode || differs(spec, parent, "ultracode")) lines.push(`ultracode: ${spec.ultracode ? "オン" : "オフ"}${differs(spec, parent, "ultracode") ? `（親は ${parent?.ultracode ? "オン" : "オフ"}）` : ""}`);
  return lines.join("\n");
}
