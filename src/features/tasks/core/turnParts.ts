// タスクが 1 回の実行に足すもの（contributor "tasks"・order 65）: 指示に添えるタスクの文脈（家系・作業場所の移動などの後ろ）。
// いまの様子（standingContext）は、チャットがつながるタスクの中身と使い方・まだ押されていない確かめで、前に AI に届けた文と同じなら chat が添えない
// （圧縮・別のセッションのあとは添え直す）。押した結果と、止まっているあいだに人が状態を移した知らせ（turnContext）は、まだ伝えていないものを一度だけ添える。
// システムプロンプトにしないのは、Claude Code が続きのセッションでは前のシステムプロンプトを使い回し、書き直した中身が届かないため。
// 手で圧縮する実行には添えない
import type { TurnContributor } from "@/features/chat/core/index";
import type { Log } from "@/foundation/core/kernel";
import type { TaskProposal } from "@shared/tasks/types";
import { answeredProposals, proposalResultsContext, RECENT_RESULTS, TASK_CONTEXT_GONE, taskContext, type AiProposalResults, type AiTaskView } from "./aiText";
import type { TaskAiViews } from "./aiView";
import type { TaskChats } from "./chats";
import { GITHUB_WAIT_SEND_MS } from "./githubStates";
import type { TaskService } from "./service";

/** 1 回に伝える確かめの結果の上限（多ければ新しいものから） */
const MAX_RESULTS = 5;

/** 伝えた確かめの結果（とそのときのタスク） */
interface Told {
  taskId: number | null;
  ids: Set<number>;
}

/** この作業で伝えた結果を置く作業の値の鍵（作業が最後まで終わったら afterTurn が覚える。圧縮前指示の回は置かない） */
const TOLD_KEY = "tasks.told";

/** この作業で添えた、止まっているあいだに移した知らせ（タスクの ID と文。作業が最後まで終わったら afterTurn が消す。圧縮前指示の回は置かない） */
const MOVED_KEY = "tasks.moved";

export interface TaskTurnDeps {
  service: Pick<TaskService, "records">;
  chats: Pick<TaskChats, "linkOf">;
  views: Pick<TaskAiViews, "taskView" | "visible" | "hiddenDirs">;
  /** プロジェクトの名前（共通のチャットがほかのプロジェクトに出した確かめの番号の前に付ける。ないプロジェクトは null） */
  projectName: (projectId: number) => string | null;
  log: Log;
}

export function createTaskTurnParts(d: TaskTurnDeps) {
  // チャットごとに、もう伝えた確かめの結果（とそのときのタスク）。前に伝えたときより後に押されたものだけを伝えるため、作業が最後まで終わったら覚える
  // （止めた・失敗した作業で伝えた結果は、次にもう一度伝える）。時刻で比べないのは、押した時刻と送った時刻が同じミリ秒だと取りこぼす・二重に伝えるため。
  // メモリだけに持ち、起動し直したら最近のものを伝える
  const told = new Map<number, Told>();
  // チャットごと・タスクごとに、止まっているあいだに人が状態を移した知らせ（stoppedWork.ts が前の作業を頼まれたチャットと取り消したチャットに置く。タスクごとに最後の 1 つ）。
  // 伝えた結果と同じく、止めた・失敗した作業で添えたものは次にもう一度添える。メモリだけに持つ（起動し直したら添えない）
  const moved = new Map<number, Map<number, string>>();

  const contributor: TurnContributor = {
    name: "tasks",
    order: 65,
    async contribute({ chat, project, kind, localCommand, perTurn }) {
      // 手で圧縮する実行は圧縮の指示だけを送る（チャットの一度だけの知らせと同じ。圧縮のあとの作業でまた添える）
      if (kind === "compact" || localCommand) return null;
      // AI に見せないノートの場所とタスクの確かめは、この送信の中で 1 回だけ読んで中身を作るのにも使い回す。見せない場所なら、前に添えた文脈も使わせない
      const dirs = d.views.hiddenDirs();
      if (!d.views.visible(project, dirs)) return { standingContext: { text: null, gone: TASK_CONTEXT_GONE } };
      const linked = d.chats.linkOf(chat);
      const taskId = linked?.task.id ?? null;
      const own = d.service.records.proposals.ofChat(chat.id);
      const taskProposals = linked ? d.service.records.proposals.ofTask(linked.task.id) : [];
      const answered = answeredProposals([...taskProposals, ...own]);
      const before = told.get(chat.id);
      const known = before && before.taskId === taskId ? before.ids : null;
      const results: AiProposalResults = known ? { list: answered.filter((p) => !known.has(p.id)).slice(0, MAX_RESULTS), recent: false } : { list: answered.slice(0, RECENT_RESULTS), recent: true };
      // 圧縮の前の指示では覚えない（要約に入らずに消えることがあるので、圧縮のあとの作業でもう一度伝える）
      if (kind !== "pre_compact") perTurn<Told>(TOLD_KEY, () => ({ taskId, ids: new Set([...(known ?? []), ...answered.map((p) => p.id)]) }));
      const notes = [...(moved.get(chat.id) ?? new Map<number, string>())];
      if (kind !== "pre_compact" && notes.length > 0) perTurn(MOVED_KEY, () => notes);
      // タスクの外（タスク候補・ほかのタスクへのつなぎ替え）にこのチャットが出した、まだ押されていない確かめ
      const otherPending = own.filter((p) => p.status === "pending" && (taskId === null || p.task_id !== taskId));
      let view: AiTaskView | null = null;
      if (linked) {
        // 読めなくても（作っている間に消されたなど）送るのは止めない。GitHub の紐づけの状態は 2 秒まで待つ（間に合わなければ最後に確認したもの）
        view = await d.views.taskView(project, linked.task, chat, { dirs, proposals: taskProposals, githubWaitMs: GITHUB_WAIT_SEND_MS }).catch((err: unknown) => {
          d.log.warn("タスクの文脈を作れませんでした", err);
          return null;
        });
      }
      // 共通のチャットがほかのプロジェクトに出した確かめは、番号の前にそのプロジェクトの名前を付ける（共通のチャットでは番号だけなら共通のタスク）
      const projectOf = (p: TaskProposal) => (p.project_id === chat.project_id ? null : d.projectName(p.project_id));
      return {
        standingContext: { text: taskContext({ task: linked && view ? { view, link: linked.link } : null, otherPending, projectOf }), gone: TASK_CONTEXT_GONE },
        turnContext: [...notes.map(([, text]) => text), proposalResultsContext(results, projectOf)].filter((t) => t !== null).join("\n\n") || null,
      };
    },
    // 伝えた結果を覚えるのは作業が最後まで終わってから（集める前に失敗したときは、作業の値が置かれていない）
    async afterTurn({ chatId, status, perTurn }) {
      const sent = perTurn<Told | null>(TOLD_KEY, () => null);
      if (status === "completed" && sent) told.set(chatId, sent);
      // 添えた知らせを消す（添えたあとに同じタスクで置き直したものは、次に添える）
      const notes = moved.get(chatId);
      if (status !== "completed" || !notes) return;
      for (const [taskId, text] of perTurn<[number, string][]>(MOVED_KEY, () => [])) if (notes.get(taskId) === text) notes.delete(taskId);
      if (notes.size === 0) moved.delete(chatId);
    },
  };
  return {
    contributor,
    /** 止まっているあいだに人が状態を移した知らせを、そのチャットの次の実行に一度だけ添える（同じタスクの前の知らせは置き換える） */
    noteMoved(chatId: number, taskId: number, text: string): void {
      moved.set(chatId, (moved.get(chatId) ?? new Map<number, string>()).set(taskId, text));
    },
    forget(chatId: number): void {
      told.delete(chatId);
      moved.delete(chatId);
    },
  };
}
