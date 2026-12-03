import "./HistoryMain.css";
import { useRef, type MouseEvent } from "react";
import type { GitCommit } from "@shared/git/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { storage } from "@/features/git/ui/storage";
import { usePageFind } from "@/foundation/ui/kit/usePageFind";
import { CommitTable } from "./CommitTable";
import { CommitView } from "./CommitView";
import { laneColor } from "./laneColors";
import type { GitLogController } from "./useGitLog";
import type { RefTarget } from "./refTarget";
import type { CommitFileTarget } from "./CommitFileMenu";

/** 履歴の右側（上にコミットの表、下に選んだコミットの詳細。境目はドラッグで動かせる）。⌘F は、下の詳細（変わったファイル・差分）の中を探す */
export function HistoryMain({
  projectId,
  log,
  commit,
  onSelect,
  onRefMenu,
  onCommitMenu,
  onFileMenu,
}: {
  projectId: number;
  log: GitLogController;
  commit?: GitCommit;
  onSelect: (commit: GitCommit) => void;
  onRefMenu: (e: MouseEvent, target: RefTarget) => void;
  /** コミットの行・詳細の見出しの右クリック（コミットのメニュー） */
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
  const find = usePageFind(detailRef, { placeholder: "このコミットを検索", className: "page-find", enabled: Boolean(commit) });

  return (
    <div className={cx("history-main", split.resizing && "resizing")}>
      <div ref={splitPaneRef} className="history-table" style={{ flexBasis: `${split.size}%` }}>
        <CommitTable log={log} selected={commit?.hash} onSelect={onSelect} onRefMenu={onRefMenu} onCommitMenu={onCommitMenu} />
      </div>
      <div className="pane-resizer-y" aria-label="コミットの表の高さを変える" {...split.handle} />
      <div ref={detailRef} className="history-detail">
        {find}
        {commit ? (
          <CommitView
            projectId={projectId}
            commit={commit}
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
