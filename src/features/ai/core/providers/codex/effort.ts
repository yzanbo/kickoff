import type { ProviderCallbacks } from "@/features/ai/core/providers/types";

/**
 * Codex の実際の推論の深さを、変わったときだけ記録 effort に残す。値の出どころは 2 つで、新しいほうを正とする:
 * スレッドを開いた応答の reasoningEffort（そのスレッドの設定）と、設定が変わった知らせ thread/settings/updated の effort
 * （turn/start に深さを渡すと「この作業とそれ以降」の設定が変わる）。
 * 開いた応答の requested は、この作業で turn/start に渡す深さ（null は指定しない）。渡すときは、開いた応答の値がそれと違えば前の設定なので残さず、変わった知らせを待つ
 */
export function createCodexEffortTracker(emit: ProviderCallbacks["emit"]) {
  let last: string | null = null;
  const note = (level: unknown) => {
    if (typeof level !== "string" || level === "" || level === last) return;
    last = level;
    emit({ type: "effort", level });
  };
  return {
    /** スレッドを開いた（thread/start・thread/resume の応答） */
    opened(level: string | null | undefined, requested: string | null) {
      if (requested !== null && level !== requested) return;
      note(level);
    },
    /** 設定が変わった（thread/settings/updated） */
    settingsUpdated(level: string | null | undefined) {
      note(level);
    },
  };
}
