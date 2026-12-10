// タスクが 1 回の実行に足すもの（contributor "tasks"・order 65）: 指示に添えるタスクの文脈（turnContext。家系・作業場所の移動などの後ろ）。
// チャットがつながるタスクの中身と使い方、確かめのまだ押されていないものと押した結果を、送るたびに書き直す（圧縮しても次の作業でまた入る）。
// システムプロンプトにしないのは、Claude Code が続きのセッションでは前のシステムプロンプトを使い回し、書き直した中身が届かないため。
// タスクのない・確かめも出していないチャットと、手で圧縮する実行には添えない
import type { TurnContributor } from "@/features/chat/core/index";
import type { Log } from "@/foundation/core/kernel";
import type { TaskProposal } from "@shared/tasks/types";
import { answeredProposals, RECENT_RESULTS, taskContext, type AiProposalResults, type AiTaskView } from "./aiText";
import type { TaskAiViews } from "./aiView";
import type { TaskChats } from "./chats";
import type { TaskService } from "./service";

/** 1 回に伝える確かめの結果の上限（多ければ新しいものから） */
const MAX_RESULTS = 5;

export interface TaskTurnDeps {
  service: Pick<TaskService, "records">;
  chats: Pick<TaskChats, "linkOf">;
  views: Pick<TaskAiViews, "taskView" | "visible" | "hiddenDirs">;
  /** プロジェクトの名前（共通のチャットがほかのプロジェクトに出した確かめの番号の前に付ける。ないプロジェクトは null） */
  projectName: (projectId: number) => string | null;
  log: Log;
}

export function createTaskTurnParts(d: TaskTurnDeps) {
  // チャットごとに、もう伝えた確かめの結果（とそのときのタスク）。前に送ったときより後に押されたものだけを伝えるため、送るたびに覚える。
  // 時刻で比べないのは、押した時刻と送った時刻が同じミリ秒だと取りこぼす・二重に伝えるため。メモリだけに持ち、起動し直したら最近のものを伝える
  const told = new Map<number, { taskId: number | null; ids: Set<number> }>();

  const contributor: TurnContributor = {
    name: "tasks",
    order: 65,
    async contribute({ chat, project, kind }) {
      // 手で圧縮する実行は圧縮の指示だけを送る（チャットの一度だけの知らせと同じ。圧縮のあとの作業でまた添える）
      if (kind === "compact") return null;
      // AI に見せないノートの場所とタスクの確かめは、この送信の中で 1 回だけ読んで中身を作るのにも使い回す
      const dirs = d.views.hiddenDirs();
      if (!d.views.visible(project, dirs)) return null;
      const linked = d.chats.linkOf(chat);
      const taskId = linked?.task.id ?? null;
      const own = d.service.records.proposals.ofChat(chat.id);
      const taskProposals = linked ? d.service.records.proposals.ofTask(linked.task.id) : [];
      const answered = answeredProposals([...taskProposals, ...own]);
      const before = told.get(chat.id);
      const known = before && before.taskId === taskId ? before.ids : null;
      const results: AiProposalResults = known ? { list: answered.filter((p) => !known.has(p.id)).slice(0, MAX_RESULTS), recent: false } : { list: answered.slice(0, RECENT_RESULTS), recent: true };
      // 圧縮の前の指示では覚えない（要約に入らずに消えることがあるので、圧縮のあとの作業でもう一度伝える）
      if (kind !== "pre_compact") told.set(chat.id, { taskId, ids: new Set([...(known ?? []), ...answered.map((p) => p.id)]) });
      // タスクの外（受け箱の候補・ほかのタスクへのつなぎ替え）にこのチャットが出した、まだ押されていない確かめ
      const otherPending = own.filter((p) => p.status === "pending" && (taskId === null || p.task_id !== taskId));
      let view: AiTaskView | null = null;
      if (linked) {
        // 読めなくても（作っている間に消されたなど）送るのは止めない
        view = await d.views.taskView(project, linked.task, chat, { dirs, proposals: taskProposals }).catch((err: unknown) => {
          d.log.warn("タスクの文脈を作れませんでした", err);
          return null;
        });
      }
      // 共通のチャットがほかのプロジェクトに出した確かめは、番号の前にそのプロジェクトの名前を付ける（共通のチャットでは番号だけなら共通のタスク）
      const projectOf = (p: TaskProposal) => (p.project_id === chat.project_id ? null : d.projectName(p.project_id));
      const text = taskContext({ task: linked && view ? { view, link: linked.link } : null, otherPending, results, projectOf });
      return text ? { turnContext: text } : null;
    },
  };
  return { contributor, forget: (chatId: number): void => void told.delete(chatId) };
}
