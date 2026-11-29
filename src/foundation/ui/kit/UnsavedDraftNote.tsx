import "./UnsavedDraftNote.css";

/**
 * 保存した値のある欄のそばに出す「保存していない書きかけ」（前に書いて保存しないまま離れた文を戻したとき）。
 * 「保存した文に戻す」で書きかけを捨てる（保存するときは欄の保存ボタン・保存の操作）
 */
export function UnsavedDraftNote({ onDiscard }: { onDiscard: () => void }) {
  return (
    <p className="unsaved-draft-note small" role="status">
      保存していない書きかけ
      <button type="button" className="link-button" onClick={onDiscard}>
        保存した文に戻す
      </button>
    </p>
  );
}
