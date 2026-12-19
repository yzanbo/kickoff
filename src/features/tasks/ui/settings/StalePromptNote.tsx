import "./StalePromptNote.css";
import type { ReactNode } from "react";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Notice } from "@/foundation/ui/kit/Notice";
import type { StalePromptState } from "./useTaskPrompt";

/**
 * 頼み方の文に、いまの Kickoff にない言葉（前の状態の id・edit_task の知らない種類。stalePromptWordsOf）があるときの知らせ（なければ出さない）。
 * 保存した文は移行で書き換えないので、前の Kickoff で直した文が古い指示のまま送られないよう知らせる。children は直し方（ボタンか案内の文）
 */
export function StalePromptNote({ words, children }: { words: readonly string[]; children: ReactNode }) {
  if (words.length === 0) return null;
  return (
    <Notice look="boxed" className="task-stale-prompt" role="status">
      <span>
        いまの Kickoff にない言葉があります（{words.join("・")}）。前の Kickoff で直した頼み方のままかもしれません。そのまま送ると、AI が近い状態を推測して進めることがあります。
      </span>
      {children}
    </Notice>
  );
}

/** 頼むボタン・直すボタンのポップオーバーの知らせ（送る文に、いまない言葉があるとき）。［既定に戻す］は ⚙ の頼み方も既定に戻す */
export function StalePromptReset({ stale }: { stale: StalePromptState }) {
  return (
    <StalePromptNote words={stale.words}>
      <span className="task-stale-prompt-actions">
        <button type="button" className="btn" data-size="xs" disabled={stale.resetting} onClick={stale.reset}>
          {stale.resetting ? "戻しています…" : "既定に戻す"}
        </button>
        <span className="muted small">⚙ の「タスクの頼み方」の文も既定に戻ります</span>
      </span>
      <ErrorText message={stale.error} />
    </StalePromptNote>
  );
}
