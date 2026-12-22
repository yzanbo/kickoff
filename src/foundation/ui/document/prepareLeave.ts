// 仕事（タスクやプロジェクトを消す・名前を変えるなど）の前に、ほかのウィンドウも含めて書きかけを確かめる。confirmLeave と違い、「保存しない」と答えたものは
// 呼ぶ側が discard か close を呼ぶまで捨てないので、仕事が失敗しても書きかけは残る。仕事の間は全部のウィンドウの入力を止める
import type { LeaveScope } from "@shared/foundation/ipc";
import { finishLeaveEverywhere, prepareLeaveEverywhere } from "@/foundation/ui/lib/desktopApp";
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";

export interface PreparedLeave {
  /** 「保存しない」と答えたものを捨てる（入力は止めたまま。仕事が書きかけの見分けを変えるなら、仕事の前に呼ぶ） */
  discard(): Promise<void>;
  /** 仕事が済んだ: 捨てて、範囲の別ウィンドウを閉じ、入力を戻す */
  close(): Promise<void>;
  /** 仕事に失敗した: discard で捨てたものを戻し、入力を戻す */
  undo(): Promise<void>;
  /** 入力を戻す（discard の前に呼べば、何も捨てない。close のあとなら何もしない） */
  release(): Promise<void>;
}

const nothing = () => Promise.resolve();

/**
 * scope の中の書きかけを確かめる（やめたら null）。返したものは、close・undo・release のどれかで必ず終える。action は何をするか（確かめの文の頭に出す 1 文）。
 * ブラウザで開いた画面では、このウィンドウだけを確かめ、答えた時点で捨てる（ほかのウィンドウを確かめる・入力を止める仕組みがない）
 */
export async function prepareLeave(scope: LeaveScope, action: string): Promise<PreparedLeave | null> {
  const preparing = prepareLeaveEverywhere(scope, action);
  if (!preparing) {
    const ok = await confirmLeave((e) => scope.under.some((head) => e.key.startsWith(head)), { action });
    return ok ? { discard: nothing, close: nothing, undo: nothing, release: nothing } : null;
  }
  const id = await preparing;
  if (id === null) return null;
  return {
    discard: () => finishLeaveEverywhere(id, "discard"),
    close: () => finishLeaveEverywhere(id, "close"),
    undo: () => finishLeaveEverywhere(id, "undo"),
    release: () => finishLeaveEverywhere(id, "release"),
  };
}
