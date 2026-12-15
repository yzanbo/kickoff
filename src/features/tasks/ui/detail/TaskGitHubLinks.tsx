import "./TaskGitHubLinks.css";
import { useState, type MouseEvent } from "react";
import { CircleDot, ExternalLink, GitPullRequest, Plus, X } from "lucide-react";
import { errorMessage } from "@shared/foundation/errors";
import { TASK_GITHUB_LINK_KIND_LABELS, type TaskGitHubLink } from "@shared/tasks/githubLinks";
import { TASK_REF_TARGET_MAX, type TaskDetail } from "@shared/tasks/types";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { useQuery } from "@/foundation/ui/query";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { open } from "@/foundation/ui/navigation/open";
import { fetchGitHubConnection } from "@/features/github/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { taskSectionFoldKey } from "./taskFoldKeys";
import { githubLinkOpenMode } from "./taskGitHubModel";

const removeFailed = reportFailure("GitHub の紐づけを外せませんでした");

/** GitHub PR・Issue 1 件の行 */
function GitHubLinkRow({
  projectId,
  number,
  item,
  inKickoff,
}: {
  projectId: number;
  number: number;
  item: TaskGitHubLink;
  inKickoff: boolean;
}) {
  const linkOpener = useLinkOpener();
  const Icon = item.kind === "pr" ? GitPullRequest : CircleDot;
  const openItem = (e: MouseEvent) => {
    if (inKickoff) {
      open({ kind: "githubItem", projectId, itemKind: item.kind, number: item.number });
      return;
    }
    linkOpener.open(e, item.url, "text");
  };
  const remove = () =>
    void tasksApi("DELETE /api/projects/:projectId/tasks/:number/github-links/:linkId", {
      params: { projectId, number, linkId: item.id },
    }).then((d) => putTaskDetail(projectId, d), removeFailed);

  return (
    <li className="task-github-row">
      <button
        type="button"
        className="list-item task-github-open"
        data-tip={inKickoff ? `Kickoff の GitHub で開く（${item.url}）` : `保存 URL を開く（${item.url}）`}
        onClick={openItem}
      >
        <Icon size={13} className="task-github-icon muted" aria-hidden />
        <span className="task-github-kind small">{TASK_GITHUB_LINK_KIND_LABELS[item.kind]}</span>
        <span className="task-github-repo">{item.repo}</span>
        <span className="task-github-number muted">#{item.number}</span>
      </button>
      <IconButton
        className="task-github-external"
        icon={ExternalLink}
        size="xs"
        iconSize={12}
        label="保存 URL を開く"
        onClick={(e) => linkOpener.open(e, item.url, "text")}
      />
      <IconButton className="task-github-remove" icon={X} size="xs" iconSize={12} label="GitHub の紐づけを外す" onClick={remove} />
    </li>
  );
}

/**
 * 「GitHub」の欄: タスクに複数の PR・Issue を URL から紐づけ、1 件ずつ開く・外す操作ができる。
 * 接続できない場合でも保存済みリンクは一覧に残し、保存 URL から開ける
 */
export function TaskGitHubLinks({ nav, detail }: { nav: TaskNav; detail: TaskDetail }) {
  const { projectId } = nav;
  const { number } = detail.task;
  const links = detail.github_links;
  const fold = useFold("tasks", taskSectionFoldKey(projectId, number, "github"), { defaultOpen: true });
  // 接続状態はリンクがあるときだけ取得する（失敗しても保存済みリンクは一覧に残し、保存 URL で開く）
  const conn = useQuery(["github.connection", projectId], () => fetchGitHubConnection(projectId), { enabled: links.length > 0 });
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    setSaving(true);
    setError(null);
    void tasksApi("POST /api/projects/:projectId/tasks/:number/github-links", {
      params: { projectId, number },
      body: { url },
    })
      .then((next) => {
        putTaskDetail(projectId, next);
        setUrl("");
        setAdding(false);
      })
      .catch((err: unknown) => setError(errorMessage(err)))
      .finally(() => setSaving(false));
  };

  return (
    <FoldSection
      look={FOLD_ROW}
      icon={GitPullRequest}
      label="GitHub"
      count={links.length}
      open={fold.open}
      onToggle={fold.toggle}
      actions={
        <IconButton
          icon={Plus}
          size="sm"
          iconSize={13}
          label="GitHub の PR・Issue を追加"
          onClick={() => {
            setError(null);
            if (!fold.open) {
              fold.set(true);
              setAdding(true);
            } else {
              setAdding((v) => !v);
            }
          }}
        />
      }
    >
      {adding && (
        <form
          className="task-github-add"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            type="text"
            inputMode="url"
            value={url}
            maxLength={TASK_REF_TARGET_MAX}
            placeholder="https://github.com/owner/repo/pull/42"
            aria-label="GitHub の PR・Issue の URL"
            onChange={(e) => {
              setUrl(e.target.value);
              if (error) setError(null);
            }}
          />
          <ErrorText message={error ?? undefined} />
          <div className="task-github-add-actions">
            <button type="submit" className="btn btn-primary" data-size="xs" disabled={saving}>
              追加
            </button>
            <button
              type="button"
              className="btn"
              data-size="xs"
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
            >
              閉じる
            </button>
          </div>
        </form>
      )}
      {links.length === 0 ? (
        <p className="task-detail-note muted small">関連する GitHub の PR・Issue の URL を［＋］から複数件紐づけられます。</p>
      ) : (
        <ul className="task-github-list">
          {links.map((item) => (
            <GitHubLinkRow
              key={item.id}
              projectId={projectId}
              number={number}
              item={item}
              inKickoff={githubLinkOpenMode(item, conn.data) === "kickoff"}
            />
          ))}
        </ul>
      )}
    </FoldSection>
  );
}
