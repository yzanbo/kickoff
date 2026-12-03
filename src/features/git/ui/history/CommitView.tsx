import "./CommitView.css";
import { List, ListTree } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import type { GitCommit, GitFileChange, GitRefs } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/git/ui/storage";
import { cx } from "@/foundation/ui/lib/cx";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { DiffView } from "@/features/git/ui/DiffView";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { ChangedFiles, toggleFolder } from "@/features/git/ui/changes/ChangedFiles";
import { CommitSummary } from "./CommitSummary";
import type { RefTarget } from "./refTarget";
import type { CommitFileTarget } from "./CommitFileMenu";
import { githubCommitUrl, useProjectGitHub } from "./projectGitHubSource";
import { gitApi } from "@/features/git/ui/api";
import { workdirInput } from "@/foundation/ui/api/workdir";

type CommitTab = "commit" | "changes";

/**
 * 履歴で選んだコミットの詳細（1 行の見出しと「コミット」「変更」のタブ）。
 * コミット: 作者・参照・SHA・親・メッセージ・変わったファイル（`CommitSummary`。ファイルを押すと「変更」でその差分）。
 * 変更: 左に変わったファイル（木・一覧）、右に選んだファイルの差分。初めは 1 つ目のファイルの差分を出す
 */
export function CommitView({
  projectId,
  commit,
  known,
  refColor,
  canPick,
  onPick,
  onRefMenu,
  onCommitMenu,
  onFileMenu,
}: {
  projectId: number;
  commit: GitCommit;
  /** ブランチ・リモート・タグの一覧（チップを手元・リモート・タグに分ける） */
  known: GitRefs | undefined;
  /** 表のこのコミットの線の色（チップを同じ色で塗る） */
  refColor: string;
  canPick: (hash: string) => boolean;
  onPick: (hash: string) => void;
  onRefMenu?: (e: MouseEvent, target: RefTarget) => void;
  /** 見出しの行の右クリック（コミットのメニュー） */
  onCommitMenu?: (e: MouseEvent, commit: GitCommit) => void;
  /** 変わったファイルの右クリック（ファイルのメニュー。「変更」ではそのファイルの差分も出す） */
  onFileMenu?: (e: MouseEvent, target: CommitFileTarget) => void;
}) {
  const target = useWorkplace(projectId);
  const at = workplaceKey(target);
  // コミットごとに読む（作業場所が変わったら同じコミットでも取り直す。その間は前の内容を出す）
  const loaded = useQuery(commit.hash, () => gitApi("GET /api/projects/:projectId/git/commits/:hash", { params: { ...workdirInput(target).params, hash: commit.hash }, query: workdirInput(target).query }), { deps: [at] });
  const detail = loaded.data;
  // 連携先が GitHub なら、SHA の横にこのコミットの GitHub のページを開くボタンを出す
  const github = useProjectGitHub(projectId);
  const [file, setFile] = useState<GitFileChange>();
  const [tab, setTab] = useState<CommitTab>("changes");
  // 変わったファイルを木で出すか（初めは木）
  const [list, setList] = useSetting(storage.settings.commitFilesTree);
  // 左のファイルの一覧の幅（境目をドラッグで変える。ダブルクリックで元に戻す）
  const { paneRef: filesPaneRef, ...filesPane } = useDragSize({ setting: storage.settings.commitFilesWidth, min: 160, keep: 320 });

  // 読み込んだら 1 つ目のファイルを選ぶ（別のコミットに変わったら、読み込むまで外す）
  useEffect(() => setFile(detail?.files[0]), [detail]);
  const files = detail?.files ?? [];
  // 木で閉じたフォルダ（初めは全部開いておく）
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());

  return (
    <div className="commit-view">
      <header className="commit-line bar" onContextMenu={onCommitMenu && ((e) => onCommitMenu(e, commit))}>
        <span className="commit-author" title={commit.email}>
          {commit.author}
        </span>
        <span className="history-hash">{commit.hash.slice(0, 9)}</span>
        <span className="muted">{formatDayTime(commit.date)}</span>
        <span className="commit-line-subject" title={commit.subject}>
          {commit.subject}
        </span>
        <Segmented
          look="toggle"
          label="コミットの詳細の表示"
          value={tab}
          onChange={setTab}
          options={[
            { value: "commit", label: "コミット" },
            { value: "changes", label: "変更" },
          ]}
        />
      </header>
      <ErrorText message={errorText(loaded.error)} className="code-search-message" />
      {tab === "commit" ? (
        <CommitSummary
          commit={commit}
          detail={detail}
          known={known}
          refColor={refColor}
          githubUrl={githubCommitUrl(github, commit.hash)}
          canPick={canPick}
          onPick={onPick}
          onOpenFile={(f) => {
            setFile(f);
            setTab("changes");
          }}
          onRefMenu={onRefMenu}
          onFileMenu={onFileMenu && ((e, f) => onFileMenu(e, { commit, file: f }))}
        />
      ) : (
        <div className={cx("commit-changes", filesPane.resizing && "resizing")}>
          <aside ref={filesPaneRef} className="commit-files" style={{ width: filesPane.size }}>
            <div className="commit-files-head">
              <span className="muted small">{detail ? `${files.length} 個のファイル` : "読み込み中…"}</span>
              <span className="spacer" />
              <IconButton icon={list ? ListTree : List} label={list ? "ツリーで表示" : "一覧で表示"} iconSize={14} onClick={() => setList(!list)} />
            </div>
            {/* 見出し（ファイルの数と表示の切り替え）は止めたまま、一覧だけを流す */}
            <div className="commit-files-body">
              <ChangedFiles
                files={files}
                tree={!list}
                selected={file?.path}
                onSelect={(path) => setFile(files.find((f) => f.path === path))}
                closed={closed}
                onToggleFolder={(path) => setClosed((prev) => toggleFolder(prev, path))}
                onFileMenu={
                  onFileMenu &&
                  ((e, f) => {
                    setFile(f);
                    onFileMenu(e, { commit, file: f });
                  })
                }
              />
            </div>
          </aside>
          <div className="pane-resizer" aria-label="ファイルの一覧の幅を変える" {...filesPane.handle} />
          {file ? (
            <DiffView projectId={projectId} file={file} staged={false} version={0} commit={commit.hash} />
          ) : (
            <p className="muted small changes-hint">ファイルを選ぶと、差分を表示します。</p>
          )}
        </div>
      )}
    </div>
  );
}
