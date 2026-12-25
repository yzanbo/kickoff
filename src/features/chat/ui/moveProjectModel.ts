// ほかのプロジェクトへ移す確かめの文（純粋関数）。コアの移す処理（POST /api/chats/:chatId/move）と同じ前提に立つ: 子チャット（孫も）は
// アーカイブ済みも一緒に移り、移したチャットはどれも、グループ・作業場所（コアの moveChats）とタスク（projectMoved）から外れる
import type { Chat } from "@shared/chat/types";
import { COMMON_WORKDIR_LABEL, isCommonProject, type ProjectKind } from "@shared/projects/kinds";

/** 外れるものを見るチャットの項目 */
type MovingChat = Pick<Chat, "group_id" | "task" | "worktree_path">;

/** 確かめて移す中身 */
interface ProjectMove {
  chats: readonly MovingChat[];
  /** chats の子孫（一緒に移る。アーカイブ済みも） */
  descendants: readonly MovingChat[];
  project: { kind: ProjectKind | null };
  /** 移す先で入れるグループの名前（入れなければ null） */
  groupName: string | null;
  /** アーカイブから戻すことの文（戻すものがなければ空） */
  restoreNote: string;
  /** 作業場所を移す予約を取りやめることの文（なければ空） */
  reservedNote: string;
}

/** 移すと外れるもの（has は、いまそのチャットに付いているか） */
interface Lost {
  label: string;
  has: (chat: MovingChat) => boolean;
}
const GROUP: Lost = { label: "グループ", has: (c) => c.group_id !== null };
const TASK_AND_WORKPLACE: readonly Lost[] = [
  { label: "タスクとのつながり", has: (c) => c.task !== null },
  { label: "作業場所（ワークツリー）", has: (c) => c.worktree_path !== null },
];

const labelsOf = (lost: readonly Lost[]): string => lost.map((l) => l.label).join("・");

/** 確かめの文。子チャットだけにあるもの（子チャットのワークツリーなど）が外れることは、移すチャットの「いまの〜」と分けて、子チャットの文に書く */
export function projectMoveMessage({ chats, descendants, project, groupName, restoreNote, reservedNote }: ProjectMove): string {
  // 移す先のグループに入れるなら、グループは外れるのでなく替わる
  const lost = groupName === null ? [GROUP, ...TASK_AND_WORKPLACE] : TASK_AND_WORKPLACE;
  const own = labelsOf(lost.filter((l) => chats.some(l.has)));
  const childOnly = labelsOf(lost.filter((l) => !chats.some(l.has) && descendants.some(l.has)));
  const enter = groupName === null ? "" : `グループ「${groupName}」に入れます。`;
  const children = `子チャット ${descendants.length} 件（孫も）も一緒に`;
  return [
    `これからの作業は、${isCommonProject(project) ? COMMON_WORKDIR_LABEL : "移した先のプロジェクトフォルダ（本体）"}で行います。`,
    "作業したファイルは元のフォルダに残ります。会話はそのまま続けられます。",
    own && enter ? `いまの${own}は外れ、${enter}` : own ? `いまの${own}は外れます。` : enter,
    restoreNote,
    reservedNote,
    descendants.length === 0 ? "" : childOnly ? `${children}移し、その${childOnly}は外れます。` : `${children}移します。`,
  ].join("");
}
