// タスクとチャットのつながり: チャットに添えるタスクを決める・タスクのチャット・つなぐ・外す・つなぎ替える・片付け・ほかのプロジェクトへ移ったとき。
// 子チャットは家系のいちばん上の親チャットと同じタスクになるので（chatLinks.ts）、どの道から来ても子チャットだけをつなぐ・外すのはここで断る。
// チャットの表は chat の店の関数だけで読む（家系は chat の lineageUpward）。知らせは SSE の tasks（タスクの記録・一覧）と chat（チャットと子孫に添えるタスク）
import type { ChatRemoveAction } from "@shared/chat/chatCleanup";
import { CHILD_CHAT_LINK_NOTE, CHILD_CHAT_UNLINK_NOTE, FILE_CHAT_NOTE, taskTitle, type ChatTask, type TaskLink } from "@shared/chat/chatTask";
import { chatName, type Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { taskFolderPath, taskNameOf } from "@shared/tasks/names";
import type { Actor } from "@shared/tasks/types";
import type { TaskWait } from "@shared/tasks/waits";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { errorMessage } from "@shared/foundation/errors";
import type { ChatStoreDeps, WorkplaceHold } from "@/features/chat/core/index";
import type { ProjectMoved } from "@/features/workplaceMove/core/index";
import { resolveChatTaskOrigin, type ChatLinkReads, type ResolvedTaskLinkOrigin } from "./chatLinks";
import type { TaskRow } from "./db/tasks";
import type { ReservedRequests } from "./reservedRequests";
import type { TaskService } from "./service";
import { releaseWorkers } from "./workerEdits";

export interface TaskChatDeps {
  service: TaskService;
  chats: Pick<ChatStoreDeps["chats"], "get" | "descendants" | "noteChats" | "republish" | "republishFamily" | "publish">;
  /** そのチャット自身から、親・親の親…の順（chat の lineageUpward。読み進めたぶんだけ親を引く） */
  upward(chat: Chat): Iterable<Chat>;
  /** プロジェクトを引く（ほかのプロジェクトへ移ったチャットの、元のプロジェクト） */
  project(id: number): Project | undefined;
  /** タスクにつないだあと（子孫も一緒につながる。作業場所のブランチを記録する） */
  linked(chatIds: readonly number[]): void;
  /** タスクの依頼の、作業場所を移してから送る予約（担当を外す前に取りやめる・残っていれば断る） */
  reserved: Pick<ReservedRequests, "cancelFor" | "refuseFor">;
  /** 子孫ごとアーカイブする・ゴミ箱に入れる（作業中・片付け中のものがあれば Conflict。own = 片付けている自分の印。chat の removeByUser） */
  removeFamily(action: ChatRemoveAction, chat: Chat, own: WorkplaceHold): void;
}

export type TaskChats = ReturnType<typeof createTaskChats>;

/** チャットに添えるタスクの形（chat の Chat の task） */
const chatTaskOf = (t: TaskRow, link: TaskLink, waits: readonly TaskWait[]): ChatTask => ({
  number: t.number,
  name: taskNameOf(t.folder),
  state: t.state,
  state_changed_at: t.state_changed_at,
  link,
  waits: waits.map(({ number, name, state, reason }) => ({ number, name, state, reason })),
});

export function createTaskChats(d: TaskChatDeps) {
  const s = d.service;
  const reads: ChatLinkReads = {
    rowOf: (chatId) => s.links.get(chatId),
    projectOf: (taskId) => s.tasks.byId(taskId)?.project_id ?? null,
    folderTask: (projectId, folder) => s.tasks.byFolder(projectId, folder)?.id ?? null,
  };
  /** チャットのつながりと由来（direct 由来か file 由来か） */
  const resolveOrigin = (chat: Chat): ResolvedTaskLinkOrigin | null => resolveChatTaskOrigin(d.upward(chat), reads);
  /** チャットのつながり */
  const resolve = (chat: Chat): { task_id: number; link: TaskLink } | null => resolveOrigin(chat);
  /** 自分のノートの場所だけで決まるタスク（行と先祖を見ない。ファイルのチャットは外せない） */
  const fileTaskOf = (chat: Chat): number | null => resolveChatTaskOrigin([chat], { ...reads, rowOf: () => undefined })?.task_id ?? null;
  /** 自分と子孫を知らせ直す（子孫は親のつながりを引き継ぐ） */
  const republishFamily = (chatId: number): void => d.chats.republishFamily(chatId);
  /**
   * そのチャットかその子孫を作業を頼まれたチャットにしているタスクのうち、which に当たるものから外す（releaseWorkers。つながりは子孫も一緒に動くので。
   * ほかのタスクの作業に使い回したチャットに、前のタスクのロックと止まった作業の取り消しを効かせない）。外したタスクの行を返す
   */
  const releaseFamily = (chatId: number, which: (t: TaskRow) => boolean): TaskRow[] => releaseWorkers(s, familyIds(chatId), which);
  /** 自分と子孫 */
  const familyIds = (chatId: number): number[] => [chatId, ...d.chats.descendants(chatId).map((c) => c.id)];

  /**
   * タスクのチャット（直につないだもの・その子孫・フォルダの中のノートのチャットとその子孫のうち、いまこのタスクにつながるもの。アーカイブしたものも）。
   * 決めたつながりで task を入れて返す（そのまま知らせれば、JSON にするときにもう一度決めない）
   */
  const chatsOf = (project: Project, task: TaskRow): Chat[] => {
    const tops = [...s.links.directChatIdsOf(task.id).map((id) => d.chats.get(id)), ...d.chats.noteChats(project.id, taskFolderPath(task.folder))];
    const found = new Map<number, Chat>();
    for (const top of tops) {
      if (!top) continue;
      for (const c of [top, ...d.chats.descendants(top.id)]) if (!found.has(c.id)) found.set(c.id, c);
    }
    const waits = s.waits.list(task.id);
    return [...found.values()].filter((c) => {
      const now = c.project_id === project.id ? resolve(c) : null;
      if (now?.task_id !== task.id) return false;
      c.task = chatTaskOf(task, now.link, waits);
      return true;
    });
  };

  /** つなぎ替えの確かめがまだ合うか（チャットが同じプロジェクトの親のないチャットで、まだそのタスクにつながっていない。子チャットはつなぎ替えない） */
  const relinkApplies = (project: Project, task: TaskRow, chatId: number): boolean => {
    const chat = d.chats.get(chatId);
    return chat !== undefined && chat.project_id === project.id && chat.parent_chat_id === null && resolve(chat)?.task_id !== task.id;
  };
  /**
   * つなぎ替えのまだ押されていない確かめのうち、つながりが変わって合わなくなったもの（人が先につないだ・チャットを移した・消した）を
   * 「済んでいます」にする（except = いま押している確かめ。押した結果で合わなくなるので除く）
   */
  const staleRelinks = (project: Project, except?: number): void => {
    const stale = s.records.proposals.staleWhere({ projectId: project.id }, (p) => {
      if (p.id === except || p.payload.kind !== "relink_chat" || p.task_id === null) return false;
      const task = s.tasks.byId(p.task_id);
      return !(task && relinkApplies(project, task, p.payload.chat_id));
    });
    for (const p of stale) if (p.task_number !== null) s.changed(project, p.task_number);
  };

  /** つなげるかを確かめる（つなげなければ断る。もう直につながっていれば null）。from = つなぎ替える前のタスク */
  const linkable = (project: Project, number: number, chatId: number, relink: boolean): { task: TaskRow; chat: Chat; from: TaskRow | undefined } | null => {
    const task = s.require(project, number);
    const chat = d.chats.get(chatId);
    if (!chat) throw new NotFound("チャットが見つかりません");
    if (chat.project_id !== project.id) throw new Invalid("つなげるのは、同じプロジェクトのチャットだけです");
    if (chat.parent_chat_id !== null) throw new Invalid(CHILD_CHAT_LINK_NOTE);
    if (s.links.get(chat.id)?.task_id === task.id) return null;
    const before = resolve(chat);
    const from = before && before.task_id !== task.id ? s.tasks.byId(before.task_id) : undefined;
    for (const t of [task, ...(from ? [from] : [])]) s.closing.refuse(t.id);
    if (from && !relink) throw new Conflict(`ほかのタスク（${taskTitle({ number: from.number, name: taskNameOf(from.folder) })}）につながっています`);
    return { task, chat, from };
  };

  /**
   * つなぐ（直に。前のつながりがほかのタスクなら、relink のときだけつなぎ替え、前のタスクの記録にも残す。except は staleRelinks の）。
   * 子チャットは断る（子チャットだけを親と違うタスクにしない。別のタスクで作業するなら、親から外してからつなぐ）。
   * ほかのタスクの依頼の予約が残っているチャットも断る（担当を外すと、予約がどのタスクのものでもなくなる。取りやめてからつなぐのは linkCleared）
   */
  const link = (project: Project, number: number, chatId: number, actor: Actor, relink: boolean, except?: number): void => {
    const found = linkable(project, number, chatId, relink);
    if (!found) return;
    const { task, chat, from } = found;
    d.reserved.refuseFor(familyIds(chat.id), (id) => id !== task.id, from ? "つなぎ替え" : "つなぐことが");
    s.links.set(chat.id, task.id, actor);
    // ほかのタスク（つなぎ替えた前のタスクも、つないでいないタスクも）の作業を頼まれたチャットのままなら、そのタスクからは外す
    for (const r of releaseFamily(chat.id, (t) => t.id !== task.id)) if (r.id !== from?.id) s.changedRow(r);
    const title = chatName(chat, "ui");
    if (from) {
      s.records.events.add(from.id, actor, { kind: "chat_unlinked", chat_id: chat.id, title, moved: true, left_project: false });
      s.changed(project, from.number);
    }
    s.records.events.add(task.id, actor, { kind: "chat_linked", chat_id: chat.id, title });
    s.changed(project, task.number);
    republishFamily(chat.id);
    staleRelinks(project, except);
    d.linked([chat, ...d.chats.descendants(chat.id)].map((c) => c.id));
  };

  /** ほかのタスクの依頼の予約があれば、取りやめて片付けが済むのを待ってからつなぐ（つなげないときは取りやめない） */
  const linkCleared = async (...[project, number, chatId, actor, relink, except]: Parameters<typeof link>): Promise<void> => {
    const found = linkable(project, number, chatId, relink);
    if (found) await d.reserved.cancelFor(familyIds(chatId), (id) => id !== found.task.id);
    link(project, number, chatId, actor, relink, except);
  };

  /** 外せるかを確かめる（外せなければ断る） */
  const unlinkable = (project: Project, number: number, chatId: number): { task: TaskRow; chat: Chat } => {
    const task = s.require(project, number);
    s.closing.refuse(task.id);
    const chat = d.chats.get(chatId);
    if (chat && chat.project_id === project.id && chat.parent_chat_id !== null) throw new Invalid(CHILD_CHAT_UNLINK_NOTE);
    const now = chat && chat.project_id === project.id ? resolve(chat) : null;
    if (!chat || now?.task_id !== task.id) throw new Conflict("このタスクにつながっていないチャットです");
    if (fileTaskOf(chat) === task.id) throw new Conflict(FILE_CHAT_NOTE);
    return { task, chat };
  };

  /** チャットがつながるタスクの行とつながり方（つながっていなければ null） */
  const linkOf = (chat: Chat): { task: TaskRow; link: TaskLink } | null => {
    const found = resolve(chat);
    const task = found ? s.tasks.byId(found.task_id) : undefined;
    return found && task ? { task, link: found.link } : null;
  };

  /** タスクに直につないだチャット（アーカイブ済みを含む。補完判定用） */
  const directChatsOf = (project: Project, task: TaskRow): Chat[] =>
    s.links.directChatIdsOf(task.id).flatMap((id) => {
      const c = d.chats.get(id);
      return c && c.project_id === project.id ? [c] : [];
    });

  return {
    /** チャットに添えるタスク（chat の provideTaskOf に渡す） */
    taskOf(chat: Chat): ChatTask | null {
      const found = linkOf(chat);
      return found && chatTaskOf(found.task, found.link, s.waits.list(found.task.id));
    },
    linkOf,
    /** 直結・file 由来を含めたつながり解決（送信前チェックの file 除外判定用） */
    originOf: (chat: Chat): { task: TaskRow; link: TaskLink; origin: "direct" | "file" } | null => {
      const found = resolveOrigin(chat);
      const task = found ? s.tasks.byId(found.task_id) : undefined;
      return found && task ? { task, link: found.link, origin: found.origin } : null;
    },
    directChatsOf,
    chatsOf,
    /** タスクにいまつながるチャット（直につないだものだけでなく、引き継ぎ・ファイルのチャットも。chatsOf の ID） */
    chatIdsOf: (project: Project, task: TaskRow): number[] => chatsOf(project, task).map((c) => c.id),
    /**
     * タスクの名前・状態・フォルダが変わったとき、タスクのチャット（決めた task を入れたまま）と previous（変える前のタスクのチャット。
     * いまはつながらないものは読み直す）を知らせ直す
     */
    changed(project: Project, taskIds: readonly number[], previous: readonly number[] = []): void {
      const chats = new Map<number, Chat | null>(previous.map((id) => [id, null]));
      for (const id of taskIds) {
        const task = s.tasks.byId(id);
        if (task) for (const c of chatsOf(project, task)) if (!chats.get(c.id)) chats.set(c.id, c);
      }
      for (const [id, chat] of chats) {
        if (chat) d.chats.publish(chat);
        else d.chats.republish([id]);
      }
    },
    republish: (chatIds: readonly number[]): void => d.chats.republish(chatIds),
    link,
    linkCleared,
    relinkApplies,
    /**
     * 外す（直のつながりの行を消す。子孫も一緒に外れる）。子チャットは断る（親と同じタスクなので、外すなら親から外してから）。
     * フォルダの中のファイルのチャットは外せない
     */
    async unlinkCleared(project: Project, number: number, chatId: number, actor: Actor): Promise<void> {
      const family = familyIds(unlinkable(project, number, chatId).chat.id);
      // このタスクの依頼の予約は、担当を外す前に取りやめる（先に外すと古い依頼になり、頼む前の状態へ戻せない）
      const own = s.require(project, number).id;
      await d.reserved.cancelFor(family, (id) => id === own);
      const { task, chat } = unlinkable(project, number, chatId);
      d.reserved.refuseFor(family, (id) => id === own, "外すことが");
      s.links.remove(chat.id);
      // 外したタスクの作業を頼まれたチャットが、そのチャットかその子孫なら外す（知らせは下のタスクの知らせ）
      releaseFamily(chat.id, (t) => t.id === task.id);
      s.records.events.add(task.id, actor, { kind: "chat_unlinked", chat_id: chat.id, title: chatName(chat, "ui"), moved: false, left_project: false });
      s.changed(project, task.number);
      republishFamily(chat.id);
      staleRelinks(project);
    },
    /** 確かめ「つなぎ替える」を押したとき（押したのは人。proposalId = 押した確かめ） */
    relinkChat: async (project: Project, task: TaskRow, chatId: number, proposalId: number): Promise<void> => linkCleared(project, task.number, chatId, "user", true, proposalId),
    /**
     * 片付けで、つないだチャットをアーカイブする・削除する（アーカイブ済みのチャットは、削除する先祖と一緒に入るもののほかは触らない）。cleaned = 片付けた数（子孫は数えない）。
     * 作業中の家系は決まりどおり残し（kept）、ほかの理由で断られたものは理由と一緒に返す（refused）。own = 片付けている自分の印（自分の片付けの中なので断られないように）
     */
    cleanUpChats(project: Project, task: TaskRow, action: ChatRemoveAction, own: WorkplaceHold): { cleaned: number; kept: string[]; refused: { name: string; reason: string }[] } {
      const open = chatsOf(project, task).filter((c) => c.archived_at === null);
      const ids = new Set(open.map((c) => c.id));
      // 子孫は先祖と一緒に片付くので、先祖がこの中にあるものは任せる（すぐ上の親だけを見ると、親だけがアーカイブ済みの孫を 2 回片付けてしまう）。
      // 片付け始める前に決める（ゴミ箱に入れた先祖は店から引けず、あとから見ると子孫が先頭に見える）
      const tops = open.filter((c) => ![...d.upward(c)].some((x) => x.id !== c.id && ids.has(x.id)));
      const result = { cleaned: 0, kept: [] as string[], refused: [] as { name: string; reason: string }[] };
      for (const c of tops) {
        const name = chatName(c, "ui");
        if ([c, ...d.chats.descendants(c.id)].some((x) => (action === "delete" || x.archived_at === null) && s.locks.busy(x.id))) {
          result.kept.push(name);
          continue;
        }
        try {
          d.removeFamily(action, c, own);
          result.cleaned += 1;
        } catch (err) {
          if (!(err instanceof Conflict)) throw err;
          result.refused.push({ name, reason: errorMessage(err) });
        }
      }
      return result;
    },
    /**
     * ほかのプロジェクトへ移ったとき（つながりの行を消し、元のタスクにつないでいたなら記録に残す。引き継ぎを外した印も消す）。
     * 移ったチャットかその子孫が、移った先でないプロジェクトのタスクの作業を頼まれたチャットなら外す（つないでいなくても。releaseWorkers）
     */
    projectMoved({ chat, fromProjectId, by }: ProjectMoved): void {
      const from = d.project(fromProjectId);
      // 移ったチャットのつなぎ替えの確かめは、元のプロジェクトではもう押せない
      if (from) staleRelinks(from);
      for (const t of releaseFamily(chat.id, (o) => o.project_id !== chat.project_id)) s.changedRow(t);
      const row = s.links.get(chat.id);
      if (!row) return;
      s.links.remove(chat.id);
      const task = row.task_id === null ? undefined : s.tasks.byId(row.task_id);
      if (task && from && task.project_id === from.id) {
        s.records.events.add(task.id, by, { kind: "chat_unlinked", chat_id: chat.id, title: chatName(chat, "ui"), moved: false, left_project: true });
        s.changed(from, task.number);
      }
      republishFamily(chat.id);
    },
    /** チャットを消した・ゴミ箱に入れたとき（そのチャットのつなぎ替えの確かめを「済んでいます」にする） */
    forgotten(chatId: number): void {
      for (const p of s.records.proposals.pendingRelinksOf(chatId)) {
        s.records.proposals.resolve(p.id, "stale");
        const project = d.project(p.project_id);
        if (project) s.changed(project, p.task_number);
      }
    },
  };
}
