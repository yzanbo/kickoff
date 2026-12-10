import "./TaskRefs.css";
import type { MouseEvent } from "react";
import { Bookmark, ClipboardList, FileText, Link, MessageSquare, StickyNote, X, type LucideIcon } from "lucide-react";
import { chatLabelText } from "@shared/chat/chatLabel";
import { TASK_REF_KIND_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskRefKind, type TaskRefView } from "@shared/tasks/types";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { cx } from "@/foundation/ui/lib/cx";
import { open } from "@/foundation/ui/navigation/open";
import { ChatLabel, useKnownChat } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { refChatId, refLabelOf, refOpenOf, refTaskOf, type RefOpen } from "@/features/tasks/ui/refModel";
import { putTaskDetail, useTaskBoardsOf } from "@/features/tasks/ui/stores";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";
import { RefAddButton } from "./RefAddButton";
import { useRefDrop } from "./useRefDrop";

/** 種類のアイコン（タスクはタスクの画面と同じ、チャット・ファイル・ノートはそれぞれの画面と同じ） */
const REF_ICONS: Record<TaskRefKind, LucideIcon> = { note: StickyNote, task: ClipboardList, file: FileText, url: Link, chat: MessageSquare };

const failed = reportFailure("参考資料を変えられませんでした");

/** 参考資料のタスクの名前（見つからなければ null・一覧がまだ届かなければ undefined）と、ほかのプロジェクトのタスクならそのプロジェクトの名前 */
interface RefTaskName {
  named: string | null | undefined;
  project: string | null;
}

/** 参考資料のタスクの名前を、そのタスクのプロジェクトの一覧から引く（ほかのプロジェクトも。ないプロジェクトの一覧は読まず、見つからないと出す） */
function useRefTaskNames(projectId: number, refs: readonly TaskRefView[]): (item: TaskRefView) => RefTaskName {
  const { projectsById, loaded } = useProjects();
  const others = refs.flatMap((r) => {
    const pointed = refTaskOf(r);
    return pointed?.projectId != null && projectsById.has(pointed.projectId) ? [pointed.projectId] : [];
  });
  const boardOf = useTaskBoardsOf([projectId, ...others]);
  return (item) => {
    const pointed = refTaskOf(item);
    if (!pointed) return { named: null, project: null };
    if (pointed.projectId === null) return { named: nameIn(boardOf(projectId).data?.tasks, pointed.number), project: null };
    const project = projectsById.get(pointed.projectId);
    if (!project) return { named: loaded ? null : undefined, project: null };
    return { named: nameIn(boardOf(project.id).data?.tasks, pointed.number), project: project.name };
  };
}

/** 一覧の中の番号のタスクの名前（一覧がまだなければ undefined） */
const nameIn = (tasks: readonly { number: number; name: string }[] | undefined, number: number): string | null | undefined => (tasks ? (tasks.find((t) => t.number === number)?.name ?? null) : undefined);

/** 参考資料 1 件（上の行に種類のアイコン・名前（押すと開く）・外す、下の行になぜ参考かのメモ（押すと直す）） */
function RefRow({ nav, number, item, task }: { nav: TaskNav; number: number; item: TaskRefView; task: RefTaskName }) {
  const { projectId } = nav;
  const chatId = refChatId(item);
  // チャットは一覧にまだなければ 1 件だけ取る（名前とプロジェクトを出すため）
  const chat = useKnownChat(chatId ?? 0, { fetch: chatId !== null });
  // チャットの名前はタスクの番号と状態も（説明は文で、見せるのは ChatLabel）
  const refChat = item.kind === "chat" ? chat : undefined;
  const named = item.kind === "task" ? task.named : refChat ? chatLabelText(refChat, "ui") : null;
  // ノート・ファイルの先がないかはコアが読むたびに添える（タスク・チャットは一覧から引く）
  const { label, tip, missing } = refLabelOf(item, named, { project: task.project, missing: item.missing });
  const target = refOpenOf(item);
  const link = useLinkOpener();
  const Icon = REF_ICONS[item.kind];
  const params = { projectId, number, refId: item.id };

  const openRef = (e: MouseEvent, to: RefOpen) => {
    if (to.kind === "note") openNoteFrom(nav, to.path);
    else if (to.kind === "file") open({ kind: "file", projectId, path: to.path });
    else if (to.kind === "url") link.open(e, to.url, "text");
    else if (to.kind === "task") to.projectId === null ? nav.openTask(to.number) : open({ kind: "task", projectId: to.projectId, number: to.number });
    else open({ kind: "chat", projectId: chat?.project_id ?? projectId, chatId: to.chatId });
  };
  const editMemo = async () => {
    const answer = await prompt({ title: "なぜ参考か", label, initial: item.memo ?? "", optional: true, maxLength: TASK_TEXT_MAX, confirmLabel: "保存" });
    if (!answer) return;
    await tasksApi("PATCH /api/projects/:projectId/tasks/:number/refs/:refId", { params, body: { memo: answer.value.trim() || null } }).then((d) => putTaskDetail(projectId, d), failed);
  };
  const remove = () => void tasksApi("DELETE /api/projects/:projectId/tasks/:number/refs/:refId", { params }).then((d) => putTaskDetail(projectId, d), failed);

  return (
    <li className="task-ref">
      <button type="button" className="list-item task-ref-open" data-tip={tip} disabled={target === null || missing} onClick={(e) => target && openRef(e, target)}>
        <Icon size={13} className="task-ref-icon muted" aria-label={TASK_REF_KIND_LABELS[item.kind]} />
        <span className="task-ref-label">{refChat ? <ChatLabel chat={refChat} /> : label}</span>
      </button>
      <button type="button" className="link-button task-ref-memo small" data-tip="なぜ参考かを直す" onClick={() => void editMemo()}>
        {item.memo ? `なぜ: ${item.memo}` : "なぜ参考かを書く"}
      </button>
      <IconButton className="task-ref-remove" icon={X} size="xs" iconSize={12} label="参考資料から外す" onClick={remove} />
    </li>
  );
}

/** 「参考資料」の欄（フォルダの外のもの: ノート・ほかのタスク・ファイル・URL・チャット。「＋」か、欄へ落として足す） */
export function TaskRefs({ nav, detail }: { nav: TaskNav; detail: TaskDetail }) {
  const fold = useFold("tasks", "detail:refs");
  // ほかのタスクの名前は一覧から引く（消したタスクは見つからないと出す。一覧が届くまでは undefined = 分からない）
  const taskNameOf = useRefTaskNames(nav.projectId, detail.refs);
  const { number } = detail.task;
  const drop = useRefDrop(nav.projectId, number, detail.refs);
  return (
    <div className={cx("task-refs-drop", drop.over && (drop.blocked ? "drop-blocked" : "drop-target"))} {...drop.props}>
      <FoldSection
        look={FOLD_ROW}
        icon={Bookmark}
        label="参考資料"
        count={detail.refs.length}
        open={fold.open}
        onToggle={fold.toggle}
        actions={<RefAddButton projectId={nav.projectId} number={number} />}
      >
        {detail.refs.length === 0 ? (
          <p className="task-detail-note muted small">フォルダの外のもの（ノート・ほかのタスク・ファイル・URL・チャット）を「＋」か、ここへ落としてつなぎ、なぜ参考かを書いておけます。</p>
        ) : (
          <ul className="task-refs">
            {detail.refs.map((item) => (
              <RefRow key={item.id} nav={nav} number={number} item={item} task={taskNameOf(item)} />
            ))}
          </ul>
        )}
      </FoldSection>
    </div>
  );
}
