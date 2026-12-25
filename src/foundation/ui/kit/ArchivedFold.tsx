import { Archive } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "./FoldHead";
import { ROW_PROGRESS_HOST, RowProgress, type RowProgressValue } from "./RowProgress";

/**
 * 一覧のいちばん下に置く、閉じたまとまり「アーカイブ済み n」（サイドバーのプロジェクトのアーカイブ済みと同じ見出し。初めは閉じていて、押すと開く）。
 * 開いているかは、場所（place）とまとまりのキー（foldKey）で覚える。中の行・カードは使う側で薄く出す（.archived）。件数が 0 なら出さない。
 * indent: 中身を字下げして縦の線でつなぐ（サイドバー）、bodyClassName: 中身を包む要素のクラス（ボードのカードの間隔 archived-fold）、
 * progress: 閉じている間、見出しの背景に塗る進み（中の行のもの。開くと中の行が塗る）
 */
export function ArchivedFold({
  place,
  foldKey,
  count,
  progress,
  indent = false,
  className,
  bodyClassName,
  children,
}: {
  place: string;
  foldKey: string;
  count: number;
  progress?: RowProgressValue | null;
  indent?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const fold = useFold(place, foldKey, { defaultOpen: false });
  const progressId = useId();
  if (count === 0) return null;
  const shown = fold.open ? null : progress;
  return (
    <FoldSection
      look={FOLD_ROW}
      className={shown ? ROW_PROGRESS_HOST : undefined}
      title={shown?.label}
      icon={Archive}
      label="アーカイブ済み"
      describedBy={shown ? progressId : undefined}
      count={count}
      open={fold.open}
      onToggle={fold.toggle}
      indent={indent}
      wrapClassName={className}
      actions={shown && <RowProgress {...shown} labelId={progressId} />}
    >
      {bodyClassName ? <div className={bodyClassName}>{children}</div> : children}
    </FoldSection>
  );
}
