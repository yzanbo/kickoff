import { cx } from "@/foundation/ui/lib/cx";

/**
 * 操作や読み込みの失敗の文（なければ何も出さない）。onRetry を渡すと、文の後ろに「もう一度」を出す
 * （読み込みに失敗して中身の代わりにこれだけを描く所で、画面を切り替えずに取り直せるように）
 */
export function ErrorText({ message, className, onRetry }: { message: string | undefined; className?: string; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <p className={cx("error small", className)}>
      {message}
      {onRetry && (
        <>
          {" "}
          <button type="button" className="link-button small" onClick={onRetry}>
            もう一度
          </button>
        </>
      )}
    </p>
  );
}
