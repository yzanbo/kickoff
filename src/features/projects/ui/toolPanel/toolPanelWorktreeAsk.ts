// ツールパネルを描かない別ウィンドウ（ノート・ターミナル・ブラウザ・サイドバーなど）の ⌘K が、そのプロジェクトのツールパネルが見ている作業場所を、
// ツールパネルを描くウィンドウに聞く（ツールパネルの作業場所はウィンドウごとにメモリにだけあり、ほかのウィンドウからは読めないため）
import { useEffect } from "react";
import { realTimers, type Timers } from "@shared/foundation/time";
import { createCell, useCell, type Cell } from "@/foundation/ui/store";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import type { AppHost } from "@/foundation/ui/shell/points";
import { drawsToolPanel } from "./toolViewOpenRequests";
import { toolPanelWorktreeOf } from "./useToolPanelWorktree";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** ツールパネルを描くウィンドウに、そのプロジェクトのツールパネルの作業場所を聞く（asker は聞いたウィンドウと聞いた回） */
    toolPanelWorktreeAsk: { projectId: number; asker: string };
    /** 聞かれた作業場所（null は本体） */
    toolPanelWorktreeIs: { projectId: number; asker: string; worktree: string | null };
  }
}

/** 答えを待つ上限（ツールパネルを描くウィンドウが読み込み中などで答えなければ、本体） */
const ASK_WAIT_MS = 1000;

/** 聞いた回の番号（同じウィンドウで続けて聞いても、前の答えを取り違えない） */
let asks = 0;

/** 聞くたびに新しい印（このウィンドウと聞いた回） */
const nextAsker = () => `${thisWindowId()}:${++asks}`;

/** ほかのウィンドウへ送る関数と、ほかのウィンドウから受ける関数（テストは createWindowBus に偽の channel を渡したもの） */
interface AskBus {
  post: typeof postWindowMessage;
  on: typeof onWindowMessage;
}

/** 作業場所の聞き方（使っている間の答えと、使い始める関数） */
interface WorktreeAsks {
  /** 届いた答え（プロジェクトごと。null は本体。聞いている間はない） */
  answers: Cell<ReadonlyMap<number, string | null>>;
  /** 使い始める（同じプロジェクトを聞いている・答えを持っているなら、その 1 回を一緒に使う）。返り値で使うのをやめる */
  use(projectId: number): () => void;
}

/**
 * 作業場所の聞き方を作る。⌘K の節はどれも同じウィンドウの同じプロジェクトを探すので、聞くのはプロジェクトにつき 1 回にして、答えを節で分ける。
 * 最後の 1 つが使うのをやめたら答えを捨てる（ツールパネルの作業場所はあとで変わりうるので、次に ⌘K を開いたときは聞き直す）
 */
export function createWorktreeAsks(bus: AskBus, timers: Pick<Timers, "timer"> = realTimers, newAsker: () => string = nextAsker): WorktreeAsks {
  const answers = createCell<ReadonlyMap<number, string | null>>(new Map());
  // 聞いているか答えを持っているプロジェクトと、使っている数・聞くのをやめる関数
  const shared = new Map<number, { users: number; stop: () => void }>();

  function ask(projectId: number): () => void {
    const asker = newAsker();
    let answered = false;
    const settle = (worktree: string | null) => {
      if (answered) return;
      answered = true;
      answers.set((prev) => new Map(prev).set(projectId, worktree));
    };
    const off = bus.on("toolPanelWorktreeIs", (m) => {
      if (m.asker === asker) settle(m.worktree);
    });
    const cancel = timers.timer(() => settle(null), ASK_WAIT_MS);
    bus.post("toolPanelWorktreeAsk", { projectId, asker });
    return () => {
      off();
      cancel();
    };
  }

  function forget(projectId: number) {
    answers.set((prev) => {
      const next = new Map(prev);
      next.delete(projectId);
      return next;
    });
  }

  return {
    answers,
    use(projectId) {
      const current = shared.get(projectId);
      if (current) current.users++;
      else shared.set(projectId, { users: 1, stop: ask(projectId) });
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const entry = shared.get(projectId);
        if (!entry || --entry.users > 0) return;
        entry.stop();
        shared.delete(projectId);
        forget(projectId);
      };
    },
  };
}

/** このウィンドウの聞き方（⌘K の節がみなこれを使う） */
const windowAsks = createWorktreeAsks({ post: postWindowMessage, on: onWindowMessage });

/**
 * そのプロジェクトのツールパネルが見ている作業場所を、ツールパネルを描くウィンドウに聞く（enabled の間だけ。プロジェクトが変わったら聞き直す。
 * 同時に使う節とは 1 回を分ける）。届くまでは undefined、本体は null
 */
export function useAskedToolPanelWorktree(projectId: number | undefined, enabled: boolean): string | null | undefined {
  useEffect(() => (enabled && projectId !== undefined ? windowAsks.use(projectId) : undefined), [enabled, projectId]);
  return useCell(windowAsks.answers, (answers) => (enabled && projectId !== undefined ? answers.get(projectId) : undefined));
}

/** ツールパネルを描くウィンドウ（本体か、ツールパネルの別ウィンドウ）: 聞かれたら、このウィンドウのツールパネルの作業場所を答える */
export const toolPanelWorktreeAnswerHost: AppHost = {
  id: "projects.toolPanelWorktreeAnswer",
  windows: "both",
  useEffect: () =>
    useEffect(
      () =>
        onWindowMessage("toolPanelWorktreeAsk", ({ projectId, asker }) => {
          if (drawsToolPanel()) postWindowMessage("toolPanelWorktreeIs", { projectId, asker, worktree: toolPanelWorktreeOf(projectId) ?? null });
        }),
      [],
    ),
};
