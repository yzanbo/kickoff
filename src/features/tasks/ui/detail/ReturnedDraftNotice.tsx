import { Notice } from "@/foundation/ui/kit/Notice";

/** ポップオーバーの先頭の知らせ: 取りやめた予約の内容が入っていることと、［既定に戻す］ */
export function ReturnedDraftNotice({ disabled, onReset }: { disabled: boolean; onReset: () => void }) {
  return (
    <Notice look="boxed" className="task-start-notice task-start-returned" role="status">
      <span>取りやめたときに選んでいた内容が入っています。</span>
      <button type="button" className="btn" data-size="xs" disabled={disabled} onClick={onReset}>
        既定に戻す
      </button>
    </Notice>
  );
}
