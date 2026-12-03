import "./HistoryMain.css";
import { X } from "lucide-react";
import { useRef, type MouseEvent } from "react";
import type { GitCommit } from "@shared/git/types";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { storage } from "@/features/git/ui/storage";
import { usePageFind } from "@/foundation/ui/kit/usePageFind";
import { CommitTable } from "./CommitTable";
import { CommitView } from "./CommitView";
import { CompareView } from "./CompareView";
import type { HistoryDetail } from "./useHistoryDetail";
import { laneColor } from "./laneColors";
import type { GitLogController } from "./useGitLog";
import type { RefTarget } from "./refTarget";
import type { CommitFileTarget } from "./CommitFileMenu";
import type { ClickKeys } from "./commitSelectionModel";

/**
 * 履歴の右側（上にコミットの表、下に選んだコミットの詳細か比べる表示。境目はドラッグで動かせる）。⌘F は、下の詳細（変わったファイル・差分）の中を探す。
 * ファイルの履歴で絞っている間は、表の上に「ファイル: パス ✕」の帯を出す
 */
export function HistoryMain({
  projectId,
  log,
  version,
  detail,
  commit,
  selected,
  onSelect,
  onRowClick,
  onRefMenu,
  onRowMenu,
  onCommitMenu,
  onFileMenu,
}: {
  projectId: number;
  log: GitLogController;
  /** Git の状態を取り直した回数（いまの作業場所と比べる表示を読み直す） */
  version: number;
  /** 下の詳細の見方（比べる表示） */
  detail: HistoryDetail;
  /** 下の詳細に出す主のコミット */
  commit?: GitCommit;
  /** 表で選んでいるコミット（主のコミットも含む） */
  selected: ReadonlySet<string>;
  /** 1 つだけ選ぶ（詳細の親を押したとき） */
  onSelect: (commit: GitCommit) => void;
  /** 表の行のクリック（⌘・Shift で足す・間をまとめる） */
  onRowClick: (commit: GitCommit, keys: ClickKeys) => void;
  onRefMenu: (e: MouseEvent, target: RefTarget) => void;
  /** 表の行の右クリック（いくつか選んだうちの行なら、選んだすべてのメニュー） */
  onRowMenu: (e: MouseEvent, commit: GitCommit) => void;
  /** 詳細の見出しの右クリック（そのコミットのメニュー） */
  onCommitMenu: (e: MouseEvent, commit: GitCommit) => void;
  /** 詳細の変わったファイルの右クリック（ファイルのメニュー） */
  onFileMenu: (e: MouseEvent, target: CommitFileTarget) => void;
}) {
  // 上のコミットの表の高さ（全体の高さに対する割合 %。下はコミットの詳細）。ドラッグ中は描き直さず、高さだけを書き換えて指に追従させる
  const { paneRef: splitPaneRef, ...split } = useDragSize<HTMLDivElement>({ setting: storage.settings.historySplit, axis: "y", unit: "%", min: 15, max: 85, write: "flexBasis" });

  const detailRef = useRef<HTMLDivElement>(null);
  // 表に読み込んであるコミット（親を押したとき選ぶ）と、その行の線の色（詳細のチップも同じ色で塗る）
  const findCommit = (hash: string) => log.commits?.find((c) => c.hash === hash);
  const refColorOf = (hash: string) => {
    const index = log.commits?.findIndex((c) => c.hash === hash) ?? -1;
    return laneColor(index >= 0 ? (log.graph.rows[index]?.color ?? 0) : 0);
  };
  const find = usePageFind(detailRef, { placeholder: "このコミットを検索", className: "page-find", enabled: Boolean(commit || detail.compare) });

  return (
    <div className={cx("history-main", split.resizing && "resizing")}>
      <div ref={splitPaneRef} className="history-table" style={{ flexBasis: `${split.size}%` }}>
        {detail.fileFilter !== null && (
          <header className="commit-line bar">
            <span className="history-band-label">ファイル:</span>
            <span className="commit-line-subject" title={detail.fileFilter}>
              {detail.fileFilter}
            </span>
            <IconButton icon={X} label="ファイルの絞り込みを外す" iconSize={14} onClick={detail.clearFilter} />
          </header>
        )}
        <div className="history-table-scroll">
          <CommitTable log={log} primary={commit?.hash} selected={selected} onClick={onRowClick} onRefMenu={onRefMenu} onCommitMenu={onRowMenu} />
        </div>
      </div>
      <div className="pane-resizer-y" aria-label="コミットの表の高さを変える" {...split.handle} />
      <div ref={detailRef} className="history-detail">
        {find}
        {detail.compare ? (
          <CompareView projectId={projectId} compare={detail.compare} view={detail} version={version} onClose={detail.closeCompare} />
        ) : commit ? (
          <CommitView
            projectId={projectId}
            commit={commit}
            view={detail}
            known={log.refs}
            refColor={refColorOf(commit.hash)}
            canPick={(hash) => Boolean(findCommit(hash))}
            onPick={(hash) => {
              const found = findCommit(hash);
              if (found) onSelect(found);
            }}
            onRefMenu={onRefMenu}
            onCommitMenu={onCommitMenu}
            onFileMenu={onFileMenu}
          />
        ) : (
          <p className="muted small changes-hint">コミットを選ぶと、変わったファイルと差分を表示します。</p>
        )}
      </div>
    </div>
  );
}
