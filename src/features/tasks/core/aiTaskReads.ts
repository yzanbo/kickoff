// タスクの AI のツールの読むもの（list_tasks・read_task）。読むだけなので聞かずに使わせる（共通のチャットはほかのプロジェクトのものも）。
// 一覧は既定で完了・取消を出さない（頼まれたら include_closed）。読むだけではチャットをつながず、つながりと次にすることを結果に添える
import { isClosedState } from "@shared/chat/chatTask";
import { chatName } from "@shared/chat/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { answeredProposals, RECENT_RESULTS, taskDetailText, taskListText } from "./aiText";
import { chatLinkText, toolTarget, type TaskToolDeps } from "./aiTaskBase";
import { GITHUB_WAIT_READ_MS } from "./githubStates";

type Turn = Pick<AiTurn, "chatId">;

export function createTaskReads(d: TaskToolDeps) {
  return {
    /** タスクとタスク候補の一覧（query で探す。完了・取消は include_closed のときだけ） */
    async list(input: { project?: string | number; query?: string; include_closed?: boolean }, turn: Turn): Promise<string> {
      const { project } = toolTarget(d, turn, input.project);
      // 取り込み待ちは数だけ使うので中身（控え・つなぐチャット）は作らず、探すのは一覧で読んだ置き場のタスク候補で
      const { board, sync } = await d.service.overview(project);
      const query = input.query?.trim() || null;
      const hits = query ? await d.service.search(project, query, sync.scan.candidateFiles) : null;
      const found = board.tasks.filter((t) => !hits || hits.tasks.includes(t.number));
      const tasks = input.include_closed ? found : found.filter((t) => !isClosedState(t.state));
      const candidates = board.candidates.filter((i) => (input.include_closed || i.state === "open") && (!hits || hits.candidates.includes(i.path)));
      return taskListText({
        project: project.name,
        empty: !board.exists,
        query,
        tasks,
        closedHidden: found.length - tasks.length,
        candidates,
        candidateDir: d.service.candidateDirOf(project),
        pendingFolders: sync.resolution.pending.length,
      });
    },

    /** 1 つのタスクの中身（ステップと参考資料・GitHub の紐づけの ID と状態（10 秒まで待つ）・確かめ・タスクのチャット・このチャットとのつながり） */
    async read(input: { number: number; project?: string | number }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const view = await d.views.taskView(project, d.service.require(project, input.number), self, { githubWaitMs: GITHUB_WAIT_READ_MS });
      // 中身を作るときにフォルダを見つけ直していることがあるので、行は読み直す
      const row = d.service.require(project, input.number);
      const chats = d.chats.chatsOf(project, row).map((c) => ({ id: c.id, title: chatName(c, "ai"), link: c.task?.link ?? null, archived: c.archived_at !== null }));
      const results = { list: answeredProposals(d.service.records.proposals.ofTask(row.id)).slice(0, RECENT_RESULTS), recent: true };
      return taskDetailText({ project: project.name, view, chats, results, self: chatLinkText(d, self, project, row) });
    },
  };
}
