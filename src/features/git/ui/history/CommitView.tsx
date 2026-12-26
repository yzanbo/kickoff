import "./CommitView.css";
import { useState, type MouseEvent } from "react";
import type { GitCommit, GitFileChange, GitRefs } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { CommitSummary } from "./CommitSummary";
import { CommitFilesPane } from "./CommitFilesPane";
import { DetailFileView } from "./DetailFileView";
import { pickDetailFile } from "./commitDetailModel";
import type { HistoryDetail } from "./useHistoryDetail";
import type { RefTarget } from "./refTarget";
import type { CommitFileTarget } from "./CommitFileMenu";
import { githubCommitUrl, useProjectGitHub } from "./projectGitHubSource";
import { commitInput, gitApi } from "@/features/git/ui/api";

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
  const loaded = useQuery(commit.hash, () => gitApi("GET /api/projects/:projectId/git/commits/:hash", commitInput(target, commit.hash)), { deps: [at] });
  const detail = loaded.data;
  // 連携先が GitHub なら、SHA の横にこのコミットの GitHub のページを開くボタンを出す
  const github = useProjectGitHub(projectId);
  const [tab, setTab] = useState<CommitTab>("changes");
  // 変わったファイルの右クリック（「コミット」「変更」のタブで同じ。どのコミットのファイルかを添える）
  const fileMenu = onFileMenu && ((e: MouseEvent, f: GitFileChange) => onFileMenu(e, { commit, file: f }));

  // 出してほしいファイル（このコミットのものだけ）
  const focused = view.focus?.hash === commit.hash ? view.focus : null;
  // 選んだファイルのパス。別のコミットに変わった・近道で頼まれたら、出してほしいファイルか、ファイルの履歴で絞ったファイル（そのときの名前）に入れ直す。
  // 絞ったファイルは、同じコミットのまま消えることがあるので、描くたびに読まず、入れ直すときに覚える
  const wanted = { hash: commit.hash, focused, path: focused?.path ?? commit.file_path };
  const [picked, setPicked] = useState(wanted);
  if (picked.hash !== wanted.hash || picked.focused !== focused) {
    setPicked(wanted);
    // 近道で頼まれたら「変更」のタブで出す（「コミット」のタブのファイルの右クリックからも）
    if (focused) setTab("changes");
  }
  const selectFile = (f: GitFileChange | undefined) => setPicked((p) => ({ ...p, path: f?.path }));
  // 読み込むまでは出さない。パスがなければ 1 つ目
  const file = pickDetailFile(detail?.files, picked.path);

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
            selectFile(f);
            setTab("changes");
          }}
          onRefMenu={onRefMenu}
          onFileMenu={fileMenu}
        />
      ) : (
        <CommitFilesPane files={detail?.files} file={file} onSelect={selectFile} onFileMenu={fileMenu}>
          {file && <DetailFileView projectId={projectId} file={file} view={view} fileAt={commit.hash} diff={{ commit: commit.hash, version: 0 }} />}
        </CommitFilesPane>
      )}
    </div>
  );
}
