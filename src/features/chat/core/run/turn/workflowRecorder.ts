// ワークフローの様子を記録に残す: 1 回につき記録 workflow の 1 行を書き換え、終わった所に印 workflow_end を足す
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { ChatEvent, ChatEventData } from "@shared/chat/chatEvent";
import { stoppedWorkflowsNotice } from "@shared/chat/workflows";
import type { ChatStoreDeps } from "@/features/chat/core/stores";

/** 途中の様子を書く間隔（サブエージェントの数だけ知らせが続くので、まとめて書く） */
const WRITE_EVERY_MS = 1000;

interface Held {
  eventId: number;
  /** 記録に書いてある様子 */
  written: WorkflowRunData;
  /** いちばん新しい様子（書いてあるものと、かかった時間だけが違うことがある） */
  latest: WorkflowRunData;
  writtenAt: number;
  timer: TimerHandle | null;
}

/** 書き換える変化があるか。動いている間のかかった時間は画面に出さないので、その変化だけでは一覧の全部を書き直さない（ほかの値が変わったときと、終わり・close で書く。コアが落ちると、最後に書いた時間のまま残る） */
function changed(a: WorkflowRunData, b: WorkflowRunData): boolean {
  const shown = (run: WorkflowRunData) => JSON.stringify(run.status === "running" ? { ...run, duration_ms: null } : run);
  return shown(a) !== shown(b);
}

interface WorkflowRecorderDeps {
  chatId: number;
  store: Pick<ChatStoreDeps, "events">;
  clock: Clock;
  /** 作業の中断の合図 */
  signal: AbortSignal;
  /** 記録を足す */
  add(event: ChatEventData): ChatEvent;
}

export interface WorkflowRecorder {
  /** AI が知らせた様子を受ける */
  note(run: WorkflowRunData): void;
  /** 作業が終わった: まだ動いているものを「途中で止まった」に書き換え、お知らせを足す（2 回目からは何もしない。あとから届いた様子は受けない） */
  close(): void;
}

/** 作業 1 回につき 1 つ作る */
export function createWorkflowRecorder({ chatId, store, clock, signal, add }: WorkflowRecorderDeps): WorkflowRecorder {
  const runs = new Map<string, Held>();
  let closed = false;

  const write = (held: Held, run: WorkflowRunData) => {
    clock.clearTimeout(held.timer);
    held.timer = null;
    held.latest = run;
    if (!changed(run, held.written)) return;
    held.written = run;
    held.writtenAt = clock.now();
    store.events.updateWorkflow(chatId, held.eventId, run);
  };

  return {
    note(reported) {
      if (closed) return;
      // 作業の中断では、Claude Code がワークフローも「停止」で閉じる。そのまま書くと、利用者がこれだけを止めたのと見分けられない（close が cut にする）
      const run: WorkflowRunData = signal.aborted && reported.status === "stopped" ? { ...reported, status: "running" } : reported;
      const held = runs.get(run.task_id);
      if (!held) {
        const { id } = add({ type: "workflow", ...run });
        runs.set(run.task_id, { eventId: id, written: run, latest: run, writtenAt: clock.now(), timer: null });
        if (run.status !== "running") add({ type: "workflow_end", task_id: run.task_id });
        return;
      }
      // 終わりを書いたあとは、終わり方を変えない（1 件だけ止めたあとに作業を中断すると、同じ停止がもう一度届き、上の読み替えで「途中で止まった」に戻る）。
      // すぐ終わるワークフローでは、再開の ID が終わりより後に届きうるので、ほかの値は受ける
      if (held.written.status !== "running") return write(held, { ...run, status: held.written.status });
      const ended = run.status !== "running";
      // 終わりと、再開するときの ID は待たずに書く（ID を書く前にアプリが終わると、続きから再開できない）
      if (ended || run.run_id !== held.written.run_id || clock.now() - held.writtenAt >= WRITE_EVERY_MS) write(held, run);
      else {
        held.latest = run;
        if (changed(run, held.written)) held.timer ??= clock.setTimeout(() => {
          held.timer = null;
          write(held, held.latest);
        }, WRITE_EVERY_MS - (clock.now() - held.writtenAt));
      }
      if (ended) add({ type: "workflow_end", task_id: run.task_id });
    },
    close() {
      if (closed) return;
      closed = true;
      const cut: WorkflowRunData[] = [];
      for (const held of runs.values()) {
        const run: WorkflowRunData = held.latest.status === "running" ? { ...held.latest, status: "cut" } : held.latest;
        write(held, run);
        if (run.status === "cut") cut.push(run);
      }
      noticeCut(cut, add);
    },
  };
}

/** 途中で止まったワークフローがあれば、お知らせを足す */
function noticeCut(cut: WorkflowRunData[], add: (event: ChatEventData) => unknown): void {
  if (cut.length > 0) add({ type: "notice", message: stoppedWorkflowsNotice(cut), stopped_workflows: cut.map((run) => run.task_id) });
}

/** 起動のときの復旧: コアが落ちて close できなかった、動いているままの行に、close と同じことをする */
export function cutLeftWorkflows(store: Pick<ChatStoreDeps, "events">, chatId: number): void {
  const cut: WorkflowRunData[] = [];
  for (const e of store.events.list(chatId, { types: ["workflow"] })) {
    if (e.type !== "workflow" || e.data.status !== "running") continue;
    const run: WorkflowRunData = { ...e.data, status: "cut" };
    store.events.updateWorkflow(chatId, e.id, run);
    cut.push(run);
  }
  noticeCut(cut, (event) => store.events.add(chatId, event));
}
