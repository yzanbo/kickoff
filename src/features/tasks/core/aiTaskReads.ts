// タスクの AI のツールの読むもの（list_tasks・read_task）。読むだけなので聞かずに使わせる（共通のチャットはほかのプロジェクトのものも）。
// 一覧は既定で済・取消を出さない（頼まれたら include_closed）。読むだけではチャットをつながず、つながりと次にすることを結果に添える
import path from "node:path";
import { isClosedState } from "@shared/chat/chatTask";
import { chatName } from "@shared/chat/types";
import { INBOX_FOLDER } from "@shared/tasks/names";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { answeredProposals, taskDetailText, taskListText } from "./aiText";
import { chatLinkText, toolTarget, type TaskToolDeps } from "./aiTaskBase";

/** read_task に添える、最近の確かめの結果の数 */
const RECENT_RESULTS = 3;

type Turn = Pick<AiTurn, "chatId">;

export function createTaskReads(d: TaskToolDeps) {
  return {
    /** タスクと受け箱の候補の一覧（query で探す。済・取消は include_closed のときだけ） */
    async list(input: { project?: string | number; query?: string; include_closed?: boolean }, turn: Turn): Promise<string> {
      const { project } = toolTarget(d, turn, input.project);
      const board = await d.service.board(project);
      const query = input.query?.trim() || null;
      const hits = query ? await d.service.search(project, query) : null;
      const found = board.tasks.filter((t) => !hits || hits.tasks.includes(t.number));
      const tasks = input.include_closed ? found : found.filter((t) => !isClosedState(t.state));
      const inbox = board.inbox.filter((i) => (input.include_closed || i.state === "open") && (!hits || hits.inbox.includes(i.path)));
      return taskListText({
        project: project.name,
        empty: !board.exists,
        query,
        tasks,
        closedHidden: found.length - tasks.length,
        inbox,
        inboxDir: path.join(d.service.rootOf(project), INBOX_FOLDER),
        pendingFolders: board.pending.length,
      });
    },

    /** 1 つのタスクの中身（ステップと参考資料の ID・確かめ・タスクのチャット・このチャットとのつながり） */
    async read(input: { number: number; project?: string | number }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const view = await d.views.taskView(project, d.service.require(project, input.number), self);
      // 中身を作るときにフォルダを見つけ直していることがあるので、行は読み直す
      const row = d.service.require(project, input.number);
      const chats = d.chats.chatsOf(project, row).map((c) => ({ id: c.id, title: chatName(c, "ai"), link: d.chats.linkOf(c)?.link ?? null, archived: c.archived_at !== null }));
      const results = { list: answeredProposals(d.service.records.proposals.ofTask(row.id)).slice(0, RECENT_RESULTS), recent: true };
      return taskDetailText({ project: project.name, view, chats, results, self: chatLinkText(d, self, project, row) });
    },
  };
}
