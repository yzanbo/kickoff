import "./OptionChoice.css";
import { AUTO_COMPACT_CHOICES, autoCompactChoiceAt } from "@shared/ai/autoCompact";
import type { ModelOption } from "@shared/ai/types";
import { EFFORT_LABELS, PERMISSION_LABELS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { effortsFor, groupModels, modelDisplayName, modelOptionLabel, permissionChoices } from "@shared/ai/models";
import { formatTokens } from "@/foundation/ui/lib/format";

/** モデルの選択肢（ファミリーごと・新しい順）。一覧にない値が選ばれていれば、その値も出す */
export function ModelOptions({ models, value }: { models: ModelOption[]; value: string | null | undefined }) {
  return (
    <>
      {value && !models.some((m) => m.value === value) && <option value={value}>{value}</option>}
      {groupModels(models).map((g) => (
        <optgroup key={g.family} label={g.family}>
          {g.items.map((i) => (
            <option key={i.value} value={i.value}>
              {modelOptionLabel(i)}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

/** Claude Code のほかの AI で、モデルを決めない（null = その AI の既定）ときの書き方（分かれば既定のモデルの名前を添える） */
export function providerDefaultModelLabel(provider: ProviderId, models: ModelOption[]): string {
  const fallback = models.find((m) => m.is_default);
  return `${PROVIDER_LABELS[provider]} の既定${fallback ? `（${modelDisplayName(models, fallback.value)}）` : ""}`;
}

/** 推論の深さを指定しない（null）ときの書き方 */
export const EFFORT_UNSET_LABEL = "指定しない（モデルの既定）";

/** そのモデルで選べる推論の深さの選択肢 */
export function EffortOptions({ model, models }: { model: ModelOption | undefined; models: readonly ModelOption[] }) {
  return (
    <>
      {effortsFor(model, models).map((level) => (
        <option key={level} value={level}>
          {EFFORT_LABELS[level]}
        </option>
      ))}
    </>
  );
}

/** そのモデルで選べる権限モードの選択肢 */
export function PermissionOptions({ model }: { model: ModelOption | undefined }) {
  return (
    <>
      {permissionChoices(model).map((p) => (
        <option key={p} value={p}>
          {PERMISSION_LABELS[p]}
        </option>
      ))}
    </>
  );
}

/** 自動圧縮の上限を指定しない（null）ときの書き方 */
export const AUTO_COMPACT_UNSET_LABEL = "既定（AI / モデル任せ）";

/** 自動圧縮の量の書き方（200000 → 「200k」、1000000 → 「1M」） */
export const autoCompactTokensText = (tokens: number) => formatTokens(tokens).replace(/m$/, "M");

/**
 * 自動圧縮の上限の選択肢（既定の値は ""）。一覧にない値が選ばれていれば、その値も小さい順の所に出す。
 * 選んだ量より手前で始まる AI では、始まる位置も添える（window = コンテキストの上限。分からなければ null）
 */
export function AutoCompactOptions({ provider, value, window }: { provider: ProviderId; value: number | null | undefined; window: number | null }) {
  const choices: number[] = [...AUTO_COMPACT_CHOICES];
  if (value && !choices.includes(value)) choices.push(value);
  return (
    <>
      <option value="">{AUTO_COMPACT_UNSET_LABEL}</option>
      {choices
        .sort((a, b) => a - b)
        .map((tokens) => {
          const at = autoCompactChoiceAt(provider, tokens, window);
          return (
            <option key={tokens} value={tokens}>
              {autoCompactTokensText(tokens)}
              {at !== null && `（約 ${autoCompactTokensText(at)} で圧縮）`}
            </option>
          );
        })}
    </>
  );
}
