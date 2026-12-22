// メインからの書きかけの確かめの頼みを、このウィンドウで行って返事をする（順番はメインの leave/leaveSession.ts。項目への頼みは leaveLocal.ts）
import type { LeaveReply, LeaveRequest, LeaveResult } from "@shared/foundation/ipc";
import type { Timers } from "@shared/foundation/time";
import { askLeave, discardLeave, isLeft, listLeave, saveLeave, settleLeave } from "./leaveLocal";
import { dirtyUnder, flushDrafts } from "./unsaved";

/** 保存の間に、利用者の答えを待っているか（DB の表の保存の確かめなど）を見る間隔 */
const WATCH_MS = 500;

export interface LeaveReceiverDeps {
  reply(id: number, reply: LeaveReply): void;
  /** 入力を止めて text を重ねる（null で戻す） */
  hold(text: string | null): void;
  /** いまから出るダイアログを見張る（返す関数は、見張り始めたあとに出たダイアログが、利用者の答えを待っているか） */
  watchDialogs(): () => boolean;
  timer: Timers["timer"];
}

/** 頼みを受ける関数を作る（同じ番号は送り直しなので、1 回だけ行う） */
export function createLeaveReceiver({ reply, hold, watchDialogs, timer }: LeaveReceiverDeps) {
  const seen = new Set<number>();
  let asking: AbortController | null = null;
  /** 最後の discard で捨てたものを戻す */
  let undo = () => {};

  const run = async (window: number, id: number, request: LeaveRequest): Promise<LeaveResult> => {
    switch (request.kind) {
      case "list": {
        const { under } = request;
        return { kind: "items", items: listLeave((e) => under === null || under.some((head) => e.key.startsWith(head)), window) };
      }
      case "hold":
        hold(request.text);
        return { kind: "ok" };
      case "release":
        asking?.abort();
        hold(null);
        return { kind: "ok" };
      case "ask": {
        reply(id, { state: "waiting" });
        const own = (asking = new AbortController());
        const answer = await askLeave(request.question, { action: request.action, window, signal: own.signal });
        if (asking === own) asking = null;
        return { kind: "answer", answer };
      }
      case "save": {
        const stop = watchAsking(id);
        const result = await saveLeave(request.at).finally(stop);
        // 保存できても、その文が書きかけのままなら進めない（並べ直すと、同じものを聞き続けてしまう）
        return { kind: "saved", ok: result.ok && !isLeft(request.at), hash: result.ok ? result.hash : null };
      }
      case "settle":
        settleLeave(request.at, request.hash);
        return { kind: "ok" };
      case "discard":
        undo = discardLeave(request.items);
        return { kind: "ok" };
      case "undiscard":
        undo();
        undo = () => {};
        return { kind: "ok" };
      case "flush":
        flushDrafts();
        return { kind: "ok" };
      case "dirtyFile":
        return { kind: "file", path: dirtyUnder(request.root, request.paths) };
    }
  };

  /** 保存の間、確かめのダイアログが出た・閉じたことをメインへ知らせる（出ている間は「進まない」と数えないように） */
  const watchAsking = (id: number): (() => void) => {
    const askingUser = watchDialogs();
    let waiting = false;
    let cancel = () => {};
    const look = () => {
      const now = askingUser();
      if (now !== waiting) reply(id, { state: now ? "waiting" : "working" });
      waiting = now;
      cancel = timer(look, WATCH_MS);
    };
    look();
    return () => cancel();
  };

  return async (window: number, id: number, request: LeaveRequest): Promise<void> => {
    if (seen.has(id)) return;
    seen.add(id);
    reply(id, { state: "working" });
    const result = await run(window, id, request).catch((e: unknown): LeaveResult => {
      console.error("[leave] 書きかけの確かめに失敗しました", e);
      return { kind: "failed" };
    });
    reply(id, { state: "done", result });
  };
}
