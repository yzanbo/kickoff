import { CORNER_COLUMNS, type CornerCounts } from "@shared/chat/stateCounts";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";

/** 角に出す順（全体の状態の並び。左上 = 作業中・右上 = 回答待ち・左下 = 未読）と、data-state の値（色の名前。位置は styles/types/status.css） */
const CORNERS = CORNER_COLUMNS.map((c) => [c, COLUMN_LOOKS[c].tone] as const);

/** 角に出す件数を「作業中 2・未読 1」の文にする（title・aria-label に使う。0 のものは出さない） */
export function cornerCountsSummary(counts: CornerCounts): string {
  return CORNERS.filter(([c]) => counts[c] > 0)
    .map(([c]) => `${COLUMN_LOOKS[c].label} ${counts[c]}`)
    .join("・");
}

/**
 * 状態ごとのチャット数を、置いた要素の角に小さな丸で重ねる（左上 = 作業中（青）・右上 = 回答待ち（オレンジ）・左下 = 未読（緑）。Dock の隅と同じ位置。
 * 色はカンバンの列と同じ。0 のものは出さない）。数は Dock の隅と同じ数え方 cornerCounts（まだ読んでいない失敗は未読、読んだあとに残った失敗は出さない）。サイドバーのプロジェクトの丸・チャットのパネルのタブのまとまりのチップで共通。
 * 置く要素は position: relative にする。丸の縁の色は、後ろの地に合わせて --corner-ring で変える（初めは --bg）
 */
export function StateCornerCounts({ counts }: { counts: CornerCounts }) {
  const shown = CORNERS.filter(([c]) => counts[c] > 0);
  if (shown.length === 0) return null;
  return (
    <span className="corner-counts">
      {shown.map(([c, cls]) => (
        <span key={c} className="corner-count" data-state={cls} aria-label={`${COLUMN_LOOKS[c].label} ${counts[c]} 件`}>
          {counts[c]}
        </span>
      ))}
    </span>
  );
}
