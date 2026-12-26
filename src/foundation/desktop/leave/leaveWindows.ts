// 書きかけの確かめを、Kickoff のウィンドウ（本体と別ウィンドウ）につなぐ。順番は leaveSession.ts、頼みの送り方は leaveCalls.ts。
// 同時に動く確かめは 1 つ（動いている間に次を頼まれたら、聞いているウィンドウを前に出して断る）。ウィンドウの番号は WebContents の ID
import { app, BrowserWindow, dialog } from "electron";
import { errorMessage } from "@shared/foundation/errors";
import { lostOnExit, mustAskOnExit, type LeaveItem } from "@shared/foundation/leave";
import { realTimers, sleep } from "@shared/foundation/time";
import { appWindows, closeQuietly, windowsClosingWith, windowsUnder } from "@/foundation/desktop/app/popouts";
import { createRendererLifetimeWatcher } from "@/foundation/desktop/app/rendererLifetime";
import type { ShutdownDrafts } from "@/foundation/desktop/app/shutdown";
import { startupLog } from "@/foundation/desktop/app/startupLog";
import { sendEvent, type IpcHandlers } from "@/foundation/desktop/ipc/register";
import { createLeaveCalls, type LeaveStall, type StallChoice } from "./leaveCalls";
import { createPreparedLeaves, PREPARED_LIMIT_MS } from "./leavePrepared";
import { runLeaveSession, type LeaveEnd } from "./leaveSession";

/** 終える前に、全部のウィンドウの控えを残し終えるのを待つ上限（終了の片付けの上限の中に収める） */
const FLUSH_LIMIT_MS = 1000;

/** 書きかけを持ちうるウィンドウ（まだ Kickoff の画面を読み込んでいない・落ちた画面は、返事をする相手がいないので除く） */
const answering = (w: BrowserWindow): boolean => !w.isDestroyed() && w.webContents.getURL() !== "" && !w.webContents.isCrashed();

const windowOf = (id: number): BrowserWindow | undefined => appWindows().find((w) => w.webContents.id === id);

const STALL_TEXTS: Record<LeaveStall, { message: string; detail: string }> = {
  silent: { message: "ウィンドウが応答しません", detail: "保存していない変更があるか、確かめられません。" },
  failed: { message: "書きかけを確かめられません", detail: "このまま進むと、そのウィンドウの保存していない変更は消えることがあります。" },
  stuck: { message: "保存が終わりません", detail: "このまま進むと、そのウィンドウの保存していない変更は消えることがあります。" },
};
const STALL_CHOICES: readonly StallChoice[] = ["wait", "skip", "cancel"];

/** 続けて出さないよう、前のダイアログが済んでから出す（いくつかのウィンドウが同時に止まったとき） */
let lastStall: Promise<unknown> = Promise.resolve();

/** 進まないウィンドウをどうするか聞く（待っている間に返事が来たら閉じる。待つのと同じ） */
function askStalled(id: number, why: LeaveStall, signal: AbortSignal): Promise<StallChoice> {
  const next = lastStall.then(async (): Promise<StallChoice> => {
    if (signal.aborted) return "wait";
    const { message, detail } = STALL_TEXTS[why];
    const win = windowOf(id);
    const options = { type: "warning" as const, message, detail, buttons: [why === "failed" ? "もう一度" : "待つ", "保存せずに進む", "やめる"], defaultId: 0, cancelId: 2, noLink: true, signal };
    startupLog(`書きかけの確かめが進みません（${why}）`);
    const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return signal.aborted ? "wait" : STALL_CHOICES[response];
  });
  lastStall = next.catch(() => undefined);
  return next;
}

const calls = createLeaveCalls({
  send: (id, callId, request) => {
    const contents = windowOf(id)?.webContents;
    if (!contents) return;
    watchWindow(contents);
    sendEvent(contents, "leave", "onRequest", id, callId, request);
  },
  ready: (id) => !(windowOf(id)?.webContents.isLoadingMainFrame() ?? true),
  stalled: askStalled,
  timers: realTimers,
});
// 閉じた・落ちた・読み込み直したウィンドウの返事は待たない
const watchWindow = createRendererLifetimeWatcher((contents) => {
  calls.lost(contents.id);
  prepared.lost(contents.id);
});

/** IPC の leave（画面からの返事） */
export const leaveHandlers: IpcHandlers["leave"] = {
  reply: (e, id, reply) => calls.reply(e.sender.id, id, reply),
  dirtyFile: (e, root, paths) => dirtyFileElsewhere(e.sender.id, root, paths),
  prepare: (e, scope, action) => {
    watchWindow(e.sender);
    return prepared.prepare(e.sender.id, scope, action);
  },
  finish: (e, id, how) => prepared.finish(e.sender.id, id, how),
};

const prepared = createPreparedLeaves({
  confirm: (scope, action) => {
    const under = (id: number) => (windowsUnder(scope.windows).some((w) => w.webContents.id === id) ? null : scope.under);
    // 閉じる・消すので、控えに残るものも聞く
    return confirmWindows({ under, needs: () => true, action });
  },
  close: (heads) => {
    for (const w of windowsUnder(heads)) closeQuietly(w);
  },
  timer: realTimers.timer,
  onExpired: () => startupLog(`書きかけを確かめたあとの仕事が ${PREPARED_LIMIT_MS / 1000} 秒で終わらないので、入力を戻します`),
});

/** 頼んだウィンドウのほかで、書きかけのあるファイルを 1 つ探す（名前の変更・ゴミ箱・置換の前。返事のないウィンドウは、待つかを聞く） */
async function dirtyFileElsewhere(asker: number, root: string, paths: string[]): Promise<string | null> {
  const others = appWindows().filter((w) => w.webContents.id !== asker && answering(w));
  const outcomes = await Promise.all(others.map((w) => calls.call(w.webContents.id, { kind: "dirtyFile", root, paths })));
  if (outcomes.some((o) => o.kind === "cancel")) throw new Error("ほかのウィンドウに保存していない変更があるか、確かめるのをやめました");
  for (const o of outcomes) if (o.kind === "done" && o.result.kind === "file" && o.result.path !== null) return o.result.path;
  return null;
}

function front(id: number): void {
  const win = windowOf(id);
  if (!win) return;
  if (win.isMinimized()) win.restore();
  app.focus({ steal: true });
  win.show();
  win.focus();
}

/** 動いている確かめ（asking = 最後に聞いたウィンドウ。確かめが済んでも、入力を戻すまでは動いているうち） */
let running: { asking: number | null } | null = null;

interface ConfirmWindowsOptions {
  /** 確かめるウィンドウ（省けば全部） */
  windows?(): BrowserWindow[];
  /** そのウィンドウで確かめる文書の見分けの頭（null・省けば全部） */
  under?(window: number): string[] | null;
  needs(item: LeaveItem): boolean;
  /** 聞かずに見るだけ（聞くものがあれば進まない） */
  quiet?: boolean;
  /** 何をするか（聞く文の頭に出す 1 文） */
  action?: string;
}

/**
 * ウィンドウの書きかけを確かめる（ok なら入力は止めたまま。終え方は LeaveEnd。必ず release で終える）。
 * ほかの確かめが動いていれば、聞いているウィンドウを前に出して断る
 */
async function confirmWindows({ windows = appWindows, under = () => null, needs, quiet, action }: ConfirmWindowsOptions): Promise<LeaveEnd> {
  if (running) {
    frontAsking();
    return { ok: false };
  }
  const session = { asking: null as number | null };
  running = session;
  const done = () => {
    if (running === session) running = null;
  };
  try {
    const end = await runLeaveSession(
      {
        windows: () => windows().flatMap((w) => (answering(w) ? [w.webContents.id] : [])),
        // 聞かずに見るだけのときは、席を外しているかもしれないので、進まないことも聞かずにやめる
        call: (id, request) => (quiet ? calls.call(id, request, async () => "cancel") : calls.call(id, request)),
        tell: calls.tell,
        front: (id) => {
          session.asking = id;
          front(id);
        },
        asker: (ids) => ids.find((id) => id === BrowserWindow.getFocusedWindow()?.webContents.id) ?? ids[0],
      },
      { under, needs, quiet, action },
    );
    if (!end.ok) {
      done();
      return end;
    }
    return {
      ...end,
      release: () => {
        end.release();
        done();
      },
    };
  } catch (e) {
    done();
    throw e;
  }
}

/** 聞いているウィンドウを前に出す（確かめが動いていなければ何もしない） */
function frontAsking(): void {
  if (running?.asking != null) front(running.asking);
}

/** 全部のウィンドウに、書きかけを控えへ残させる（返事のないウィンドウは待たない）。残し終えたか */
export async function flushWindows(): Promise<boolean> {
  const flushing = Promise.all(appWindows().filter(answering).map((w) => calls.call(w.webContents.id, { kind: "flush" }, async () => "cancel")));
  const done = await Promise.race([flushing.then((all) => all.every((o) => o.kind === "done" || o.kind === "lost")), sleep(FLUSH_LIMIT_MS).then(() => false)]);
  if (done) return true;
  startupLog(`書きかけの控えが ${FLUSH_LIMIT_MS / 1000} 秒で残し終わりません`);
  calls.cancelAll();
  return false;
}

/** 終える前の確かめの終わり（終えるのをやめたら、捨てた書きかけと止めた入力を戻す。終えるときはそのまま） */
let quitEnd: Extract<LeaveEnd, { ok: true }> | null = null;

/** アプリを終える前の確かめ（registerShutdown に渡す） */
export const quitDrafts: ShutdownDrafts = {
  ask: async () => {
    try {
      const end = await confirmWindows({ needs: mustAskOnExit, action: "Kickoff を終了します。" });
      // 終えると決まったので、入力は止めたまま捨てる
      if (end.ok) {
        quitEnd = end;
        await end.discard();
      }
      return end.ok;
    } catch (e) {
      // 確かめの不具合で、終えられなくしない（控えに残る分は、このあと残す）
      startupLog(`書きかけを確かめられませんでした: ${errorMessage(e)}`);
      return true;
    }
  },
  front: frontAsking,
  cancel: calls.cancelAll,
  release: async () => {
    const end = quitEnd;
    quitEnd = null;
    try {
      // 入力より先に戻す（書き足したあとに戻すと、書き足した分が消える）
      await end?.undo();
    } catch (e) {
      startupLog(`捨てた書きかけを戻せませんでした: ${errorMessage(e)}`);
    } finally {
      end?.release();
    }
  },
  flush: flushWindows,
};

/**
 * 本体を閉じてよいか（setMainCloseGuard に渡す）。一緒に閉じる別ウィンドウの書きかけも確かめる（本体が読み込み中・落ちているときは、別ウィンドウの分だけ）。
 * 閉じると見えなくなるので、控えに残るものも聞く
 */
export async function confirmMainClose(main: BrowserWindow): Promise<boolean> {
  const together = () => windowsClosingWith(main);
  const end = await confirmWindows({ windows: () => [...(main.webContents.isLoadingMainFrame() ? [] : [main]), ...together()], needs: () => true, action: "Kickoff のウィンドウを閉じます。" });
  if (!end.ok) return false;
  await end.discard();
  for (const win of together()) closeQuietly(win);
  end.release();
  return true;
}

// 控えに戻す・コアを起動し直す前の確かめ（全部のウィンドウを読み込み直す）
export const confirmForRestart = (action: string): Promise<LeaveEnd> => confirmWindows({ needs: lostOnExit, action });

/** 更新を入れる前の確かめ。利用者がボタンを押したときは ⌘Q と同じに聞き、待っていた作業が終わったときは、消える書きかけがあれば進まない */
export const confirmForUpdate = (how: "ask" | "quiet"): Promise<LeaveEnd> =>
  how === "ask" ? confirmWindows({ needs: mustAskOnExit, action: "Kickoff を更新して開き直します。" }) : confirmWindows({ needs: lostOnExit, quiet: true });
