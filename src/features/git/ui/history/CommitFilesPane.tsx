import { List, ListTree } from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";
import type { GitFileChange } from "@shared/git/types";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { useNarrowerThan } from "@/foundation/ui/hooks/useNarrowerThan";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/git/ui/storage";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ChangedFiles, toggleFolder } from "@/features/git/ui/changes/ChangedFiles";

/** 右の差分・中身に要る幅（一覧の幅 ＋ これが入らなければ、一覧を上・差分を下に積む） */
const DIFF_MIN_WIDTH = 320;

/**
 * 履歴の詳細の、左に変わったファイル（木・一覧）、右に選んだファイルの中身（children。差分かファイル全体）を並べる所。
 * コミットの「変更」のタブと、比べる表示で同じものを使う。files が undefined の間は読み込み中。
 * 狭いとき（既定の幅のツールパネルなど）は、覚えた一覧の幅のまま並べると差分の欄が 0 になるので、一覧を上・差分を下に積む
 */
export function CommitFilesPane({
  files,
  file,
  onSelect,
  onFileMenu,
  emptyText = "変わったファイルはありません。",
  children,
}: {
  files: readonly GitFileChange[] | undefined;
  /** 選んでいるファイル */
  file: GitFileChange | undefined;
  onSelect: (file: GitFileChange | undefined) => void;
  /** ファイルの右クリック（右クリックしたファイルを選んでから呼ぶ） */
  onFileMenu?: (e: MouseEvent, file: GitFileChange) => void;
  /** ファイルが 1 つもないときの文 */
  emptyText?: string;
  children: ReactNode;
}) {
  // 変わったファイルを木で出すか（初めは木）
  const [list, setList] = useSetting(storage.settings.commitFilesTree);
  // 左のファイルの一覧の幅（境目をドラッグで変える。ダブルクリックで元に戻す）
  const { paneRef: filesPaneRef, ...filesPane } = useDragSize({ setting: storage.settings.commitFilesWidth, min: 160, keep: DIFF_MIN_WIDTH });
  const { ref: rootRef, narrow: stacked } = useNarrowerThan<HTMLDivElement>(filesPane.size + DIFF_MIN_WIDTH);
  // 木で閉じたフォルダ（初めは全部開いておく）
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const shown = files ?? [];

  return (
    <div ref={rootRef} className={cx("commit-changes", filesPane.resizing && "resizing", stacked && "stacked")}>
      <aside ref={filesPaneRef} className="commit-files" style={stacked ? undefined : { width: filesPane.size }}>
        <div className="commit-files-head">
          <span className="muted small">{files ? `${files.length} 個のファイル` : "読み込み中…"}</span>
          <span className="spacer" />
          <IconButton icon={list ? ListTree : List} label={list ? "ツリーで表示" : "一覧で表示"} iconSize={14} onClick={() => setList(!list)} />
        </div>
        {/* 見出し（ファイルの数と表示の切り替え）は止めたまま、一覧だけを流す */}
        <div className="commit-files-body">
          <ChangedFiles
            files={shown}
            tree={!list}
            selected={file?.path}
            onSelect={(path) => onSelect(shown.find((f) => f.path === path))}
            closed={closed}
            onToggleFolder={(path) => setClosed((prev) => toggleFolder(prev, path))}
            onFileMenu={
              onFileMenu &&
              ((e, f) => {
                onSelect(f);
                onFileMenu(e, f);
              })
            }
          />
        </div>
      </aside>
      {!stacked && <div className="pane-resizer" aria-label="ファイルの一覧の幅を変える" {...filesPane.handle} />}
      {file ? children : <p className="muted small changes-hint">{files?.length === 0 ? emptyText : "ファイルを選ぶと、差分を表示します。"}</p>}
    </div>
  );
}
