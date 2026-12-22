import { useId } from "react";
import { AutoCompactOptions } from "@/features/ai/ui";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import type { AutoCompactState } from "./useAutoCompact";

/**
 * チャット欄のメーターの詳細の「自動圧縮の上限」: このチャットの上限（トークン数）を選ぶ。効くのは次のやり取りから。
 * 見出しを左・選択欄を右に置く 1 行（下の「圧縮前指示」の開閉の行とそろえる）で、その下に実際に始まる位置か、設定どおりにならない理由・変えられない理由を出す
 */
export function AutoCompactSelect({ state }: { state: AutoCompactState }) {
  const id = useId();
  const lineId = `${id}-line`;
  const line = state.blocked ?? state.line;
  return (
    <>
      <div className="context-auto-compact">
        <label htmlFor={id} data-tip="このチャットだけに、次のやり取りから効きます（新しいチャットの初めの値は、設定の「AI の既定」で選びます）">
          自動圧縮の上限
        </label>
        <select
          id={id}
          value={state.tokens ?? ""}
          disabled={state.saving || state.blocked !== null}
          aria-describedby={line ? lineId : undefined}
          onChange={(e) => state.change(e.target.value ? Number(e.target.value) : null)}
        >
          <AutoCompactOptions provider={state.provider} value={state.tokens} window={state.window} />
        </select>
      </div>
      {line && (
        <p id={lineId} className="context-auto-compact-line">
          {line}
        </p>
      )}
      <ErrorText message={state.error} />
    </>
  );
}
