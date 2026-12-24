import { type MouseEvent } from "react";
import { CircleDot, ExternalLink, GitPullRequest, X } from "lucide-react";
import { TASK_GITHUB_LINK_KIND_LABELS, type TaskGitHubLink } from "@shared/tasks/githubLinks";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { scopeLabelFor, useOpen, useOpenScope } from "@/foundation/ui/navigation/openScope";
import { GitHubStateIcon } from "@/features/github/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import type { TaskGitHubRow } from "@/features/tasks/ui/useTaskGitHubStates";

const removeFailed = reportFailure("GitHub の紐づけを外せませんでした");

/**
 * GitHub PR・Issue 1 件の行（view は taskGitHubModel の githubLinkRowView）。1 行目は状態（色付き）と題名、2 行目は種類・番号と、開いている PR なら CI・衝突・承認
 * （問題のあるものだけ赤）、マージ済みならいつ・どこへ。3 行目は PR のブランチ。リポジトリ名は、連携先と違う（otherRepo）ときだけ出す。
 * 状態を取れなければ、1 行目に種類・リポジトリ・番号、2 行目に「状態を取れません」（理由は data-tip）
 */
export function TaskGitHubLinkRow({ projectId, number, link, view, inKickoff, otherRepo }: { projectId: number; number: number; link: TaskGitHubLink } & TaskGitHubRow) {
  const linkOpener = useLinkOpener();
  const open = useOpen();
  const target = { kind: "githubItem", projectId, itemKind: link.kind, number: link.number } as const;
  const openPlace = scopeLabelFor(useOpenScope(), target) ?? "Kickoff の GitHub ";
  const KindIcon = link.kind === "pr" ? GitPullRequest : CircleDot;
  const openItem = (e: MouseEvent) => {
    if (inKickoff) {
      open(target);
      return;
    }
    linkOpener.open(e, link.url, "text");
  };
  const remove = () =>
    void tasksApi("DELETE /api/projects/:projectId/tasks/:number/github-links/:linkId", {
      params: { projectId, number, linkId: link.id },
    }).then((d) => putTaskDetail(projectId, d), removeFailed);
  const where = (
    <span className="task-github-where">
      <span className="task-github-kind small">{TASK_GITHUB_LINK_KIND_LABELS[link.kind]}</span>
      {(otherRepo || !view.item) && <span className="task-github-repo">{link.repo}</span>}
      <span className="task-github-number muted">#{link.number}</span>
    </span>
  );

  return (
    <li className="task-github-row">
      <button
        type="button"
        className="list-item task-github-open"
        data-tip={inKickoff ? `${openPlace}で開く（${link.url}）` : `保存 URL を開く（${link.url}）`}
        onClick={openItem}
      >
        {view.item ? <GitHubStateIcon item={view.item} size={14} /> : <KindIcon size={13} className="muted" aria-hidden />}
        <span className="task-github-lines">
          {view.item ? (
            <span className="task-github-line task-github-first">
              <span className="task-github-state" data-pr-state={view.tone ?? undefined}>
                {view.stateLabel}
              </span>
              <span className="task-github-title">{view.item.title}</span>
            </span>
          ) : (
            <span className="task-github-line">{where}</span>
          )}
          <span className="task-github-line task-github-meta small">
            {view.item && where}
            {view.checks.map((check) => (
              <span key={check.text} className="task-github-check muted" data-problem={check.problem || undefined}>
                {check.text}
              </span>
            ))}
            {view.merged && <span className="task-github-check muted">{view.merged}</span>}
            {view.note && (
              <span className="task-github-note muted" data-tip={view.noteTip ?? undefined}>
                {view.note}
              </span>
            )}
          </span>
          {view.branches && (
            <span className="task-github-branches muted" data-tip={`${view.branches.head} → ${view.branches.base}`}>
              <span className="task-github-head">{view.branches.head}</span>
              <span className="task-github-base">→ {view.branches.base}</span>
            </span>
          )}
        </span>
      </button>
      <IconButton
        className="task-github-external"
        icon={ExternalLink}
        size="xs"
        iconSize={12}
        label="保存 URL を開く"
        onClick={(e) => linkOpener.open(e, link.url, "text")}
      />
      <IconButton className="task-github-remove" icon={X} size="xs" iconSize={12} label="GitHub の紐づけを外す" onClick={remove} />
    </li>
  );
}
