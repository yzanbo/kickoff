import "./CommitView.css";
import { useEffect, useState, type MouseEvent } from "react";
import type { GitCommit, GitFileChange, GitRefs } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { DiffView } from "@/features/git/ui/DiffView";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { CommitSummary } from "./CommitSummary";
import { CommitFilesPane } from "./CommitFilesPane";
import { CommitFileAtView, DetailViewToggle } from "./CommitFileAtView";
import { pickDetailFile } from "./commitDetailModel";
import type { HistoryDetail } from "./useHistoryDetail";
import type { RefTarget } from "./refTarget";
import type { CommitFileTarget } from "./CommitFileMenu";
import { githubCommitUrl, useProjectGitHub } from "./projectGitHubSource";
import { gitApi } from "@/features/git/ui/api";
import { workdirInput } from "@/foundation/ui/api/workdir";

type CommitTab = "commit" | "changes";

/**
 * 履歴で選んだコミットの詳細（1 行の見出しと「コミット」「変更」のタブ）。
 * コミット: 作者・参照・SHA・親・メッセージ・変わったファイル（`CommitSummary`。ファイルを押すと「変更」でその差分）。
 * 変更: 左に変わったファイル（木・一覧）、右に選んだファイルの差分かそのコミットのときの中身全体（「差分｜ファイル全体」）。
 * 初めは 1 つ目のファイル（右クリックの近道で出してほしいファイル・ファイルの履歴で絞ったファイルがあればそれ）を出す
 */
export function CommitView({
  projectId,
  commit,
  view,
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
  /** 詳細の見方（右側の「差分｜ファイル全体」と、右クリックの近道で出してほしいファイル） */
  view: Pick<HistoryDetail, "view" | "setView" | "focus">;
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

  // 出してほしいファイル（このコミットのものだけ）
  const focused = view.focus?.hash === commit.hash ? view.focus : null;
  // 読み込んだら、出してほしいファイル・ファイルの履歴で絞ったファイル（そのときの名前）・1 つ目の順に選ぶ（別のコミットに変わったら、読み込むまで外す）
  useEffect(() => setFile(pickDetailFile(detail?.files, focused?.path ?? commit.file_path)), [detail, focused]);
  // 近道で頼まれたら「変更」のタブで出す（「コミット」のタブのファイルの右クリックからも）
  useEffect(() => {
    if (focused) setTab("changes");
  }, [focused]);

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
        <CommitFilesPane files={detail?.files} file={file} onSelect={setFile} onFileMenu={onFileMenu && ((e, f) => onFileMenu(e, { commit, file: f }))}>
          {file &&
            (view.view === "file" ? (
              <CommitFileAtView projectId={projectId} hash={commit.hash} file={file} view={view.view} onViewChange={view.setView} />
            ) : (
              <DiffView projectId={projectId} file={file} staged={false} version={0} commit={commit.hash} headerExtra={<DetailViewToggle value={view.view} onChange={view.setView} />} />
            ))}
        </CommitFilesPane>
      )}
    </div>
  );
}
