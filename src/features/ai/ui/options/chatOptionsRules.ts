// チャット欄の選択（モデル・推論の深さ・権限モード・ファストモード・ultracode と規模・自動圧縮の上限）の純粋な決まり: 既定の当て方と、モデルに合わない選択の外し方
import { CHAT_ONLY_INITIAL, type ChatOptions, type ProviderId } from "@shared/settings/types";
import type { ModelOption } from "@shared/ai/types";
import { fitAutoCompactTokens } from "@shared/ai/autoCompact";
import { providerCan } from "@shared/ai/providers";

/** 既定を当てた先（プロジェクト。"app" = プロジェクトなしで設定の既定）と AI */
export interface DefaultedFor {
  target: number | "app";
  provider: ProviderId;
}

/**
 * 新しいチャットの選択に既定（設定とプロジェクトの既定を重ねたもの）を当てる。
 * keepModel: 既定が届く前に自分で選んだモデルは残す（開いて初めて当てるとき）。プロジェクトを替えたときは、そのプロジェクトの既定にすべて当て直す
 */
function withDefaults(current: ChatOptions, defaults: ChatOptions, keepModel: boolean): ChatOptions {
  return { ...defaults, model: keepModel ? (current.model ?? defaults.model) : defaults.model };
}

/**
 * 新しいチャットに既定を当てた選択（当てなくてよければ null）。prev は前に当てた先（まだなら null）、next はいまの先。
 * 同じ先・同じ AI なら当てない（あとで既定を変えても、選び直したものは変えない）。AI だけを替えたら、モデル・推論の深さ・自動圧縮の上限だけを新しい AI の既定にし、ultracode と規模は初め（オフ）に戻す
 * （権限モードは利用者が選んだまま。使えなければ fitChatOptions で外れる）。開いて初めて当てるときは既定が届く前に選んだモデルを残し、プロジェクトを替えたらすべて当て直す
 */
export function initialChatOptions(current: ChatOptions, defaults: ChatOptions, prev: DefaultedFor | null, next: DefaultedFor): ChatOptions | null {
  if (prev?.target === next.target && prev.provider === next.provider) return null;
  if (prev && prev.target === next.target) return { ...current, ...CHAT_ONLY_INITIAL, model: defaults.model, effort: defaults.effort, auto_compact_tokens: defaults.auto_compact_tokens };
  return withDefaults(current, defaults, prev === null);
}

/** 新しいチャットを作ったあと、同じ欄で続けて作る次のチャットの選択: ultracode と規模は初め（オフ）に戻し、モデルなどは選んだまま残す */
export const nextChatStart = (options: ChatOptions): ChatOptions => ({ ...options, ...CHAT_ONLY_INITIAL });

/**
 * 一覧にないモデル（ほかの AI のモデル・その AI の既定 = null）を、その AI の既定のモデル（一覧の `is_default`。なければ null）に直す。
 * 一覧が届くまでと、一覧の外の名前も受け付ける AI（表の any_model）は直さない
 */
export function fallbackModel(models: readonly ModelOption[], model: string | null, provider: ProviderId): string | null {
  if (providerCan(provider, "any_model") || models.length === 0 || models.some((m) => m.value === model)) return model;
  return models.find((m) => m.is_default)?.value ?? null;
}

/**
 * 選択をモデルに合わせる（変えなくてよければ同じ物を返す）: 一覧にないモデルは fallbackModel、そのモデルが対応していない深さ・Auto mode・ファストモードは外す。
 * モデルが分からない（一覧にない・届く前）ときはモデルのほかを外さない（ファストモード・ultracode のない AI では常にオフにする）。
 * ultracode は、対応していないモデルに替えても外さない（対応するモデルに戻したらまた効く。効かせるかは effectiveUltracode）
 */
export function fitChatOptions(options: ChatOptions, models: readonly ModelOption[], provider: ProviderId): ChatOptions {
  const model = fallbackModel(models, options.model, provider);
  const current = models.find((m) => m.value === model);
  const effort = current && options.effort && !current.efforts.includes(options.effort) ? null : options.effort;
  const permission_mode = current && options.permission_mode === "auto" && !current.supports_auto_mode ? "default" : options.permission_mode;
  const fast_mode = !providerCan(provider, "fast_mode")
    ? false
    : current && options.fast_mode && current.supports_fast_mode === false
      ? false
      : options.fast_mode;
  const auto_compact_tokens = fitAutoCompactTokens(provider, options.auto_compact_tokens);
  const { ultracode, workflow_size } = providerCan(provider, "ultracode") ? options : CHAT_ONLY_INITIAL;
  const fitted: ChatOptions = { model, effort, permission_mode, fast_mode, ultracode, workflow_size, auto_compact_tokens };
  return sameChatOptions(fitted, options) && auto_compact_tokens === options.auto_compact_tokens ? options : fitted;
}

/**
 * 2 つの ChatOptions の、作業ごとの項目（RunOptions。自動圧縮の上限のほか）がすべて等しいか。
 * 自動圧縮の上限は見ない（既存のチャットではすぐ保存して届くので、それで送る前の編集を消さないように）
 */
export function sameChatOptions(a: ChatOptions, b: ChatOptions): boolean {
  return (
    a.model === b.model &&
    a.effort === b.effort &&
    a.permission_mode === b.permission_mode &&
    a.fast_mode === b.fast_mode &&
    a.ultracode === b.ultracode &&
    a.workflow_size === b.workflow_size
  );
}

/** 既存のチャットから受け取った選択（そのときの AI と、作業ごとの項目） */
export interface ReceivedChatOptions {
  provider: ProviderId;
  options: ChatOptions;
}

/**
 * 描くたびの選択と、覚え直す受け取った値（覚え直さなくてよければ received は null）。
 * 受け取った値が前回から変わったら（AI か作業ごとの項目）、その値をモデルに合わせたものを選択にする（同じ描画で、前の選択を合わせ直した値で上書きしない。
 * 上書きすると、覚え直した受け取った値はもう変わらないので、追従が失われたままになる）。変わらなければ、いまの選択（送る前の編集を含む）をモデルに合わせるだけ
 */
export function nextChatOptions(
  picked: ChatOptions,
  synced: ReceivedChatOptions | null,
  received: ReceivedChatOptions | null,
  models: readonly ModelOption[],
  provider: ProviderId,
): { picked: ChatOptions; received: ReceivedChatOptions | null } {
  const followed = received === null ? null : synced === null ? received.options : syncedInitialOptions(synced, received);
  return { picked: fitChatOptions(followed ?? picked, models, provider), received: followed === null ? null : received };
}

/** 前回受け取った initial と比べて AI または作業ごとの項目のいずれかが変わったときだけ新しい初期値を返す */
export function syncedInitialOptions(
  prev: { provider: ProviderId; options: ChatOptions },
  next: { provider: ProviderId; options: ChatOptions },
): ChatOptions | null {
  if (prev.provider !== next.provider || !sameChatOptions(prev.options, next.options)) return next.options;
  return null;
}
