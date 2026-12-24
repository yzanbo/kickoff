import type { MouseEvent } from "react";
import { Bookmark, CircleDot, Files, GitPullRequest } from "lucide-react";
import { TASK_GITHUB_LINK_KIND_LABELS, type TaskGitHubLink } from "@shared/tasks/githubLinks";
import { TASK_REF_KIND_LABELS, type TaskDetail, type TaskRefView } from "@shared/tasks/types";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { ChatLabel } from "@/features/chat/ui";
import { GitHubStateIcon } from "@/features/github/ui";
import { TaskFileTree, useTaskFiles } from "@/features/tasks/ui/parts/TaskFileTree";
import type { GitHubLinkRowView } from "@/features/tasks/ui/taskGitHubModel";
import { REF_ICONS, useRefTaskNames, useRefView, type RefTaskName } from "@/features/tasks/ui/useRefViews";
import { useTaskGitHubStates } from "@/features/tasks/ui/useTaskGitHubStates";
import { refRowPlace } from "./relatedModel";

/**
 * タスク関連ウィンドウの左の一覧: そのタスクの「ファイル」「参考資料」「GitHub PR・Issue」。押すと右のタブで開く（もう開いていればそのタブ）。
 * 見て開くだけで、足す・外す・メモを直すのはタスクの画面でする
 */
export function RelatedSidebar({ projectId, detail, error, onHide }: { projectId: number; detail: TaskDetail | null | undefined; error: string | undefined; onHide: () => void }) {
  return (
    <>
      <div className="task-related-head">
        <span className="small muted">タスクの資料</span>
        <span className="spacer" />
        <ListHideButton size={13} label="タスクの資料の一覧を隠す" onHide={onHide} />
      </div>
      <div className="task-related-body">
        <ErrorText message={error} />
        {detail && (
          <>
            <FilesSection projectId={projectId} detail={detail} />
            <RefsSection projectId={projectId} detail={detail} />
            <GitHubSection projectId={projectId} detail={detail} />
          </>
        )}
      </div>
    </>
  );
}

interface SectionProps {
  projectId: number;
  detail: TaskDetail;
}

function FilesSection({ projectId, detail: { task } }: SectionProps) {
  const fold = useFold("tasks", "related:files");
  const { nodes, count } = useTaskFiles(projectId, task, fold.open);
  const open = useOpen();
  return (
    <FoldSection look={FOLD_ROW} icon={Files} label="ファイル" count={count} open={fold.open} onToggle={fold.toggle}>
      <TaskFileTree task={task} nodes={nodes} onOpen={(path) => open({ kind: "note", projectId, path })} />
    </FoldSection>
  );
}

function RefsSection({ projectId, detail: { refs } }: SectionProps) {
  const fold = useFold("tasks", "related:refs");
  const taskNameOf = useRefTaskNames(projectId);
  return (
    <FoldSection look={FOLD_ROW} icon={Bookmark} label="参考資料" count={refs.length} open={fold.open} onToggle={fold.toggle}>
      {refs.length === 0 ? (
        <p className="task-detail-note muted small">参考資料はありません。タスクの画面で足せます。</p>
      ) : (
        <ul className="task-related-rows">
          {refs.map((item) => (
            <RefRow key={item.id} projectId={projectId} item={item} task={taskNameOf(item)} />
          ))}
        </ul>
      )}
    </FoldSection>
  );
}

/** 参考資料 1 行（チャットとほかのタスクは Kickoff の本体で開き、「本体で開く」と添える） */
function RefRow({ projectId, item, task }: { projectId: number; item: TaskRefView; task: RefTaskName }) {
  const { label, tip, missing, target, chat } = useRefView(item, task);
  const link = useLinkOpener();
  const open = useOpen();
  const place = refRowPlace(target, missing);
  const Icon = REF_ICONS[item.kind];
  const openRef = (e: MouseEvent) => {
    if (target === null) return;
    if (target.kind === "url") link.open(e, target.url, "text");
    else if (target.kind === "chat") open({ kind: "chat", projectId: chat?.project_id ?? projectId, chatId: target.chatId });
    else if (target.kind === "task") open({ kind: "task", projectId: target.projectId ?? projectId, number: target.number });
    else open({ kind: target.kind, projectId, path: target.path });
  };
  return (
    <li>
      <button type="button" className="list-item task-related-row" data-tip={item.memo ? `${tip}（なぜ: ${item.memo}）` : tip} disabled={place === "none"} onClick={openRef}>
        <Icon size={13} className="muted" aria-label={TASK_REF_KIND_LABELS[item.kind]} />
        <span className="task-related-name">{chat ? <ChatLabel chat={chat} /> : label}</span>
        {place === "main" && <span className="task-related-aside muted">本体で開く</span>}
      </button>
    </li>
  );
}

function GitHubSection({ projectId, detail }: SectionProps) {
  const fold = useFold("tasks", "related:github");
  const { rowOf } = useTaskGitHubStates(projectId, detail, fold.open);
  const links = detail.github_links;
  return (
    <FoldSection look={FOLD_ROW} icon={GitPullRequest} label="GitHub PR・Issue" count={links.length} open={fold.open} onToggle={fold.toggle}>
      {links.length === 0 ? (
        <p className="task-detail-note muted small">紐づけた PR・Issue はありません。タスクの画面で足せます。</p>
      ) : (
        <ul className="task-related-rows">
          {links.map((link) => {
            const { view, inKickoff } = rowOf(link);
            return <GitHubRow key={link.id} projectId={projectId} link={link} view={view} inKickoff={inKickoff} />;
          })}
        </ul>
      )}
    </FoldSection>
  );
}

/** PR・Issue 1 行（題名。状態を取れなければリポジトリと番号で、Kickoff の中で開けないものは保存した URL を開く） */
function GitHubRow({ projectId, link, view, inKickoff }: { projectId: number; link: TaskGitHubLink; view: GitHubLinkRowView; inKickoff: boolean }) {
  const linkOpener = useLinkOpener();
  const open = useOpen();
  const KindIcon = link.kind === "pr" ? GitPullRequest : CircleDot;
  const state = view.stateLabel ?? view.note;
  const where = `${TASK_GITHUB_LINK_KIND_LABELS[link.kind]} ${link.repo}#${link.number}`;
  const openItem = (e: MouseEvent) => {
    if (inKickoff) open({ kind: "githubItem", projectId, itemKind: link.kind, number: link.number });
    else linkOpener.open(e, link.url, "text");
  };
  return (
    <li>
      <button type="button" className="list-item task-related-row" data-tip={[where, state, view.noteTip].filter(Boolean).join("・")} onClick={openItem}>
        {view.item ? <GitHubStateIcon item={view.item} size={14} /> : <KindIcon size={13} className="muted" aria-hidden />}
        <span className="task-related-name">{view.item?.title ?? where}</span>
        {view.item && <span className="task-related-aside muted">#{link.number}</span>}
      </button>
    </li>
  );
}
