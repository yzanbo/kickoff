import "./TaskGitHubLinks.css";
import { useState } from "react";
import { GitPullRequest, Plus } from "lucide-react";
import { errorMessage } from "@shared/foundation/errors";
import { TASK_REF_TARGET_MAX, type TaskDetail } from "@shared/tasks/types";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import type { GitHubHeadMark } from "@/features/tasks/ui/taskGitHubModel";
import { useTaskGitHubStates } from "@/features/tasks/ui/useTaskGitHubStates";
import { DraftHold, DraftHoldArea } from "./sections/draftHold";
import { useSectionFold } from "./sections/useSectionFold";
import { TaskGitHubLinkRow } from "./TaskGitHubLinkRow";

/**
 * 「GitHub」の欄: タスクに複数の PR・Issue を URL から紐づけ、1 件ずつ開く・外す操作ができる。
 * 状態は、欄を畳んでいても見出しの右に出すので、画面が見えている（visible）間は useTaskGitHubStates が GitHub に聞く。
 * 聞けなくても保存済みの紐づけは一覧に残し、保存 URL から開ける
 */
export function TaskGitHubLinks({ nav, detail, visible }: { nav: TaskNav; detail: TaskDetail; visible: boolean }) {
  const { projectId } = nav;
  const { number } = detail.task;
  const links = detail.github_links;
  const fold = useSectionFold(projectId, detail.task, "github", false);
  const { rowOf, head } = useTaskGitHubStates(projectId, detail, visible);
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
        <>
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
          <HeadMarks marks={head} />
        </>
      }
    >
      <DraftHoldArea hold={fold.hold}>
        <DraftHold active={adding && url.trim() !== ""} />
      </DraftHoldArea>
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
          {links.map((link) => (
            <TaskGitHubLinkRow
              key={link.id}
              projectId={projectId}
              number={number}
              link={link}
              {...rowOf(link)}
            />
          ))}
        </ul>
      )}
    </FoldSection>
  );
}

/** 見出しの右の、状態の言葉（狭ければ後ろの状態から省き、マージを止めているものは残す。乗せると全文） */
function HeadMarks({ marks }: { marks: readonly GitHubHeadMark[] }) {
  if (marks.length === 0) return null;
  return (
    <span className="task-github-head-marks" title={marks.map((m) => m.text).join("・")}>
      <span className="task-github-states">{marks.filter((m) => !m.blocking).map(markOf)}</span>
      {marks.filter((m) => m.blocking).map(markOf)}
    </span>
  );
}

const markOf = (mark: GitHubHeadMark) => (
  <span key={mark.text} className="task-github-mark" data-pr-state={mark.tone ?? undefined} data-problem={mark.blocking || undefined}>
    {mark.text}
  </span>
);
