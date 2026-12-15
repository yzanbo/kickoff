import "./CommitTable.css";
import { useEffect, useRef, type MouseEvent } from "react";
import type { GitCommit } from "@shared/git/types";
import { cx } from "@/foundation/ui/lib/cx";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { rowLanes, type GraphRow } from "./commitGraph";
import { laneColor } from "./laneColors";
import { RefBadges } from "./CommitRefBadges";
import type { RefTarget } from "./refTarget";
import type { GitLogController } from "./useGitLog";
import type { ClickKeys } from "./commitSelectionModel";

/** グラフの 1 列の幅と、1 行の高さ（px） */
const LANE = 12;
const ROW = 26;
/** 列が多くても、グラフの幅はここまで（はみ出た線は切る） */
const MAX_LANES = 12;
const x = (lane: number) => lane * LANE + LANE / 2;

/** 2 点を結ぶ線（列が変わるところは、なめらかに曲げる） */
function edgePath(from: number, to: number, y1: number, y2: number) {
  if (from === to) return `M ${x(from)} ${y1} L ${x(to)} ${y2}`;
  const mid = (y1 + y2) / 2;
  return `M ${x(from)} ${y1} C ${x(from)} ${mid}, ${x(to)} ${mid}, ${x(to)} ${y2}`;
}

/**
 * 1 行分のグラフ（上半分・下半分の線と、コミットの点。マージは中を抜いた点）。
 * 幅はその行で使う列まで（件名を、その行の線のすぐ右から始める。履歴全体でいちばん広い所の幅をどの行にも取ると、1 本道の所でも線と件名の間が大きく空く）
 */
function GraphCell({ row, merge }: { row: GraphRow; merge: boolean }) {
  const width = Math.min(rowLanes(row), MAX_LANES) * LANE;
  return (
    <svg className="graph-cell" width={width} height={ROW} aria-hidden>
      {row.top.map((e, i) => (
        <path key={`t${i}`} d={edgePath(e.from, e.to, 0, ROW / 2)} stroke={laneColor(e.color)} />
      ))}
      {row.bottom.map((e, i) => (
        <path key={`b${i}`} d={edgePath(e.from, e.to, ROW / 2, ROW)} stroke={laneColor(e.color)} />
      ))}
      <circle cx={x(row.col)} cy={ROW / 2} r={4} stroke={laneColor(row.color)} fill={merge ? "var(--bg)" : laneColor(row.color)} />
    </svg>
  );
}

/**
 * コミットの表（列: 線つきの件名・作者・コミットの番号・日時）。⌘クリック・Shift クリックでいくつでも選べ、選んだ行はどれも選んだ見た目にする。
 * 主のコミット（下の詳細に出す行）が見えるようにスクロールする。
 * 狭いときは件名の文よりチップを残し、作者・番号・日時の列を順に隠す（CSS の @container history-list）
 */
export function CommitTable({
  log,
  primary,
  reveal,
  jumping,
  selected,
  onClick,
  onRefMenu,
  onCommitMenu,
}: {
  log: GitLogController;
  /** 下の詳細に出している主のコミット */
  primary?: string;
  reveal: number;
  jumping: boolean;
  /** 選んでいるコミット（主のコミットも含む） */
  selected: ReadonlySet<string>;
  /** 行のクリック（⌘ は足す・外す、Shift は間をまとめて足す。Ctrl も ⌘ と同じに扱う） */
  onClick: (commit: GitCommit, keys: ClickKeys) => void;
  /** チップの右クリック（ブランチ・タグのメニュー） */
  onRefMenu?: (e: MouseEvent, target: RefTarget) => void;
  /** 行の右クリック（コミットのメニュー。チップの上はチップのメニューが先に受ける） */
  onCommitMenu?: (e: MouseEvent, commit: GitCommit) => void;
}) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  // 主のコミットを選び直したとき・表を読み終えたとき（ファイルの履歴で絞る・外すと読み直す）に見えるようにする
  const ready = log.commits !== undefined;
  useEffect(() => {
    primaryRef.current?.scrollIntoView({ block: "nearest" });
  }, [primary, ready, log.file, reveal]);

  if (!log.commits) return <p className="muted small changes-empty">読み込み中…</p>;
  if (log.commits.length === 0) return <p className="muted small changes-empty">まだコミットがありません。</p>;
  return (
    <ul className="history-list" aria-label="コミット">
      {log.commits.map((commit, i) => {
        const isPrimary = primary === commit.hash;
        return (
          <li key={commit.hash}>
            <button
              ref={isPrimary ? primaryRef : undefined}
              className={cx("list-item history-row", selected.has(commit.hash) && "selected")}
              aria-current={isPrimary || undefined}
              title={commit.subject}
              // Shift クリックで件名の文字が選ばれないようにする
              onMouseDown={(e) => e.shiftKey && e.preventDefault()}
              onClick={(e) => onClick(commit, { meta: e.metaKey || e.ctrlKey, shift: e.shiftKey })}
              onContextMenu={onCommitMenu && ((e) => onCommitMenu(e, commit))}
            >
              <GraphCell row={log.graph.rows[i]} merge={commit.parents.length > 1} />
              <span className="history-subject">
                {commit.refs.length > 0 && (
                  <span className="history-refs">
                    <RefBadges refs={commit.refs} known={log.refs} color={laneColor(log.graph.rows[i].color)} onMenu={onRefMenu} />
                  </span>
                )}
                <span className="history-subject-text">{commit.subject}</span>
              </span>
              <span className="history-author" title={commit.email}>
                {commit.author}
              </span>
              <span className="history-hash">{commit.hash.slice(0, 7)}</span>
              <span className="history-date" title={new Date(commit.date).toLocaleString("ja-JP")}>
                {formatDayTime(commit.date)}
              </span>
            </button>
          </li>
        );
      })}
      {log.more && (
        <li>
          <button className="history-more" disabled={log.loadingMore || jumping} onClick={() => void log.loadMore()}>
            {log.loadingMore ? "読み込み中…" : "さらに読み込む"}
          </button>
        </li>
      )}
    </ul>
  );
}
