import "./RowProgress.css";
import type { CSSProperties } from "react";

/** 塗る行に付けるクラス（RowProgress を直に入れる要素に付ける。塗る範囲と、地の上・文字の下に重ねる順を決める） */
export const ROW_PROGRESS_HOST = "row-progress-host";

/** 塗る割合（0〜1）と、読み上げに渡す文 */
export interface RowProgressValue {
  ratio: number;
  label: string;
}

/**
 * 行の背景に塗る進み（左から ratio（0〜1）の幅まで薄い青）。目に見えるのは色だけなので、label を読み上げに渡す
 * （aria-label のある行では中の文が読まれないので、行の名前にも足す）。行の名前より後に読まれるよう、行の中身の最後に置く。
 * labelId: label の id。ピントの当たるボタンの外に置く行では、ボタンの aria-describedby で指す（キーで移ったときにも読まれるように）
 */
export function RowProgress({ ratio, label, labelId }: RowProgressValue & { labelId?: string }) {
  return (
    <span className="row-progress">
      <span className="row-progress-fill" style={{ "--row-progress-ratio": ratio } as CSSProperties} />
      <span id={labelId} className="row-progress-label">{label}</span>
    </span>
  );
}
