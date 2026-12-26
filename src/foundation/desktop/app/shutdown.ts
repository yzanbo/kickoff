import { app, autoUpdater, BrowserWindow, dialog, powerMonitor, powerSaveBlocker, session } from "electron";
import { systemClock } from "@/foundation/core/clock";
import type { CoreProcess } from "./coreProcess";
import { desktopPlatform, hostPlatform } from "@/foundation/desktop/platform/index";
import { stopChildElectronApps } from "./childApps";
import { closingChecksOf, collectQuitQuestions, createQuitRequest, quitReasonOf, runClosing, runningChatsQuestion, type QuitCheck, type QuitLeave, type QuitQuestion, type QuitReason } from "./quitConfirm";
import { holdQuit, type HoldEnd } from "./quitHold";
import { shutdownLimitMs } from "./shutdownLimit";
import { childAppsNote, coreCloseNote, createShutdownTimeline, type ShutdownTimeline } from "./shutdownTimeline";
import { startupLog } from "./startupLog";
import { hideWindowsForHold, hideWindowsForQuit } from "./window";
import { errorMessage } from "@shared/foundation/errors";
import { sleep } from "@shared/foundation/time";

/** 書きかけの確かめ（leave/leaveWindows.ts。土台のウィンドウの部品を読むので、src/app/desktop が渡す） */
export interface ShutdownDrafts extends QuitLeave {
  /** 全部のウィンドウの書きかけを控えに残させる（自分で時間を切る） */
  flush(): Promise<unknown>;
}

/** 待ち終えたわけ（起動の記録） */
const HOLD_END_TEXTS: Record<HoldEnd, string> = { done: "済んだ", skipped: "もう一度終了を頼まれた", reopened: "開き直したので、終えるのをやめた", stuck: "進まないので、待つのをやめた" };

/** 子の Electron のアプリが終わるのを待つ上限（残りの時間はコアに回す） */
const CHILD_APPS_WAIT_MS = 3000;
/** コアに残す最後の余り（終わりを待ち切れなければ SIGTERM を送って先へ進む） */
const CORE_CLOSE_MARGIN_MS = 300;

/**
 * 終了時の片付け（before-quit）: preventDefault → 終了が決まったらウィンドウとアプリを隠す → 自分から起動した Electron のアプリ → コアのプロセス（close を頼み、終わるのを待つ。
 * ターミナルのシェル・DB も）の順に止めて exitKeepingNotifications。片付けは 5 秒で打ち切る（コアに裏の仕事 = ワークツリーの後片付けがある間だけ 30 秒。shutdownLimit.ts）。app.quit() は呼び直さない（ウィンドウだけ閉じてアプリが残る）。
 * 手順ごとにかかった時間は、終える直前に起動の記録へ 1 行で書く（ウィンドウを隠すので、遅かったときにどの手順で待ったかを後から追うため。shutdownTimeline.ts）。
 * reallyExit はメインの後片付けを飛ばすので、コアは必ず先に終わらせる（メインが先に消えると、コアは片付けの途中で止まる）。
 * 作業中のチャットがあれば、片付けの前に終了してよいかを聞く（⌘Q・メニュー・Dock・AppleScript の quit。名前はコアに RPC の runningChats で聞く）。
 * 機能が登録した「終える前に聞くもの」（quitChecks）もチャットのあとに集め、1 つのダイアログで聞く。終了が決まったら、終わり方（QuitReason）を
 * 渡して機能の closing を、子やコアを止める前に待つ（扱いを終わり方で変える機能のため。機能の印は土台が読めないので、ここで見分ける）。
 * そのあと、保存していない書きかけを全部のウィンドウで確かめる（drafts。控えに残るものは聞かない）。終了が決まったら、片付けの前に控えを残させる。
 * 利用者に頼まれた仕事（ストレージのまとめての削除）が残っていれば、ウィンドウを隠したまま全部済むのを待ってから片付ける（quitHold.ts。開き直したらやめる）。
 * 待つ間は、チャットの作業（コアの pauseForQuit）と機能の仕事（beforeHold）を止めておく。
 * Mac の終了・再起動・ログアウトと、アプリの中の更新と、シグナル（kill -TERM・Ctrl+C）では聞かない（止めた作業は、次に起動したときの再開の確かめで聞く）
 */
export function registerShutdown(core: () => CoreProcess | undefined, cleanupLocalFiles: () => Promise<void>, quitChecks: readonly QuitCheck<CoreProcess>[], drafts: ShutdownDrafts) {
  /** 終了が決まったときの処理を持つもの（登録は起動のときに決まり、あとで変わらない） */
  const closingChecks = closingChecksOf(quitChecks);
  /** 届いた終わり方の印（どれもなければ ⌘Q などの user） */
  const seen = { system: false, update: false, signal: false };
  // Mac の終了・再起動・ログアウト: 聞くと Mac の終了を止めてしまう
  void app.whenReady().then(() => powerMonitor.on("shutdown", () => (seen.system = true)));
  // アプリの中の更新（quitAndInstall）は before-quit より先にこれが届く。Squirrel が入れられなければ error が届いてアプリは終わらないので、印を戻す
  if (process.platform === "darwin") {
    autoUpdater.on("before-quit-for-update", () => (seen.update = true));
    autoUpdater.on("error", () => (seen.update = false));
  }
  // シグナル（開発版を kill -TERM で止める・ターミナルの Ctrl+C）: 聞く相手がいないので、聞かずに終える。
  // ready の後に置く: Electron は起動の途中で自分の受け手を置き、それより前の Node の受け手は呼ばれずに印のないまま終わる（⌘Q と同じに聞いてしまう）
  void app.whenReady().then(() => {
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      process.on(signal, () => {
        seen.signal = true;
        app.quit();
      });
    }
  });

  const cleanupAndExit = async (coreToClose: CoreProcess, timeline: ShutdownTimeline, reason: QuitReason) => {
    // 確認のダイアログ（ウィンドウのシート）が済んでから隠す。Dock のアイコンは残し、終わるまでの間も「まだ動いている」と分かるようにする
    startupLog("終了が決まりました。ウィンドウを隠して片付けます");
    hideWindowsForQuit();
    desktopPlatform.hideApp();
    // ウィンドウを隠してから聞く（聞くのに待っても、終了が遅く見えない）。聞けなければいつもの上限
    const lingering = await timeline.measure("lingering", () => coreToClose.call("lingeringWork").catch(() => 0), (n) => `${n} 件`);
    const limitMs = shutdownLimitMs(lingering);
    const deadline = Date.now() + limitMs;
    startupLog(`終わり方: ${reason}`);
    const stopProcesses = async () => {
      // 聞けない終わり方・聞かない書きかけも、次に開いたら戻るように、控えを残させる。更新はウィンドウを壊す前に済ませてある
      if (reason !== "update") await timeline.measure("drafts", () => drafts.flush());
      // 機能の終える前の処理（動いている仕事を止める・切り離すなど）は、コアを止める前に済ませる（コアに頼む処理もあるため）。あるときだけ測る
      if (closingChecks.length > 0) {
        const results = await timeline.measure("before_close", () => runClosing(closingChecks, reason), (all) => `${all.length} 件`);
        for (const result of results) {
          if (result.status === "rejected") console.error("[main] 終える前の処理に失敗しました", result.reason);
        }
      }
      await timeline.measure("child_apps", () => stopChildElectronApps(CHILD_APPS_WAIT_MS, hostPlatform, desktopPlatform), childAppsNote);
      // ターミナルのシェルもコアが止める（core.close）。残りの時間で終わらなければ SIGTERM
      await timeline.measure("core", () => coreToClose.close(Math.max(500, deadline - Date.now() - CORE_CLOSE_MARGIN_MS)), coreCloseNote);
    };
    // ファイルの片付けは子やコアを待たずに始め、同じ待ち時間の上限に収める
    const cleanup = Promise.allSettled([timeline.measure("local_files", () => Promise.resolve().then(cleanupLocalFiles)), stopProcesses()]).then((results) => {
      for (const result of results) {
        if (result.status === "rejected") console.error("[main] 終了の片付けに失敗しました", result.reason);
      }
      return false;
    });
    const timedOut = await Promise.race([cleanup, sleep(limitMs).then(() => true)]);
    if (timedOut) timeline.note(`${limitMs / 1000} 秒で打ち切り`);
    await exitKeepingNotifications(timeline);
  };

  const enterHold = (coreToClose: CoreProcess, remaining: number | null, onReopen: () => void) => {
    startupLog(remaining === null ? "頼まれた仕事が残っているかをコアが答えないので、ウィンドウを隠して聞き直します" : `頼まれた仕事が ${remaining} 件残っているので、ウィンドウを隠して、済むまで待ちます`);
    // 待つ間は見えないところで動くので、チャットの作業は止めておく
    const pauseChats = (on: boolean) => void coreToClose.call("pauseForQuit", on).catch((e: unknown) => startupLog(`待つ間のチャットを${on ? "止め" : "戻せ"}ませんでした: ${errorMessage(e)}`));
    pauseChats(true);
    const stop = hideWindowsForHold(() => {
      pauseChats(false);
      for (const check of quitChecks) check.onReopen?.();
      onReopen();
    });
    desktopPlatform.hideApp();
    // ウィンドウのないアプリは macOS が処理を遅らせるので、待つ間は止める
    const blocker = powerSaveBlocker.start("prevent-app-suspension");
    // 待つ間に落ちても書きかけが戻るように、控えは先に残させる。長く待つことがあるので、録音なども先に止める
    void Promise.allSettled([drafts.flush(), ...quitChecks.map((c) => c.beforeHold?.())]).then((results) => {
      for (const result of results) if (result.status === "rejected") console.error("[main] 待つ前の処理に失敗しました", result.reason);
    });
    return () => {
      stop();
      powerSaveBlocker.stop(blocker);
    };
  };

  const requestQuit = createQuitRequest({
    begin: () => createShutdownTimeline(Date.now),
    questions: async (coreToClose: CoreProcess, timeline) => {
      // 作業中のチャットが先（聞けなければ聞かない = コアが詰まっていても終えられる）。登録したものは、あるときだけ測る
      const chats = await timeline.measure("running_chats", () => coreToClose.call("runningChats"), (list) => `${list.length} 件`).catch(() => []);
      const others = quitChecks.length === 0 ? [] : await timeline.measure("quit_checks", () => collectQuitQuestions(coreToClose, quitChecks), (list) => `${list.length} 件`);
      const first = runningChatsQuestion(chats);
      return [...(first ? [first] : []), ...others];
    },
    confirm: (question, timeline, signal) => timeline.measure("confirm", () => confirmQuit(question, signal), (quit) => (quit ? "終了する" : "やめる")),
    leave: drafts,
    hold: async (coreToClose, timeline, signal) => {
      const remaining = () => coreToClose.call("workBeforeQuit");
      const alive = () => coreToClose.state === "ready" || coreToClose.state === "unresponsive";
      const end = await timeline.measure("hold", () => holdQuit({ remaining, alive, enter: (left, onReopen) => enterHold(coreToClose, left, onReopen), clock: systemClock }, signal), (how) => HOLD_END_TEXTS[how]);
      if (end !== "done") startupLog(`終える前の待ち: ${HOLD_END_TEXTS[end]}`);
      return end !== "reopened";
    },
    close: (coreToClose, timeline, reason) => void cleanupAndExit(coreToClose, timeline, reason),
  });
  app.on("before-quit", (e) => {
    const coreToClose = core();
    // コアがなければ止めるもの（シェルもコアの子）がない
    if (!coreToClose) return;
    e.preventDefault();
    void requestQuit(coreToClose, quitReasonOf(seen));
  });
}

/** 終了してよいかを聞く（聞くものをまとめた 1 つのダイアログ。Return =［終える側のボタン］・Esc =［やめる］）。終了するなら true。signal はもう一度 ⌘Q されたら中断） */
async function confirmQuit({ message, detail, quitLabel }: QuitQuestion, signal: AbortSignal): Promise<boolean> {
  const options = { signal, type: "warning" as const, message, detail, buttons: [quitLabel, "やめる"], defaultId: 0, cancelId: 1, noLink: true };
  // 前にあるウィンドウのシートにする（なければ、アプリのダイアログ）。前にウィンドウがないとき（ウィンドウを閉じて Dock から消えている・
  // メニューバーのメニューから終了した）は、ダイアログがほかのアプリの後ろに隠れないよう、先に Kickoff を前に出す
  const parent = BrowserWindow.getFocusedWindow();
  if (!parent) app.focus({ steal: true });
  const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
  return response === 0;
}

/** 保存を書き出すのを待つ時間（flushStorageData は書き終わりを知らせないため） */
const STORAGE_FLUSH_WAIT_MS = 300;

/**
 * 通知センターの通知を残したまま終わる。
 * app.exit() で普通に終わると、Electron が後片付けで、この起動で出した通知を通知センターから消す
 * （NotificationPresenter を壊すときに、持っている通知をすべて removeDeliveredNotifications する。残す手立ては公開されていない）。
 * そこで、localStorage と Cookie を書き出してから、Electron の後片付けを通らずにプロセスを終える。
 * DB などコアの片付けは、呼ぶ前に済ませておく
 */
async function exitKeepingNotifications(timeline: ShutdownTimeline) {
  const reallyExit = (process as NodeJS.Process & { reallyExit?: (code: number) => never }).reallyExit;
  if (!reallyExit) {
    startupLog(timeline.summary());
    return app.exit(0);
  }
  try {
    await timeline.measure(
      "storage",
      async () => {
        session.defaultSession.flushStorageData();
        const flushed = await Promise.race([session.defaultSession.cookies.flushStore().then(() => true), sleep(1000).then(() => false)]);
        await sleep(STORAGE_FLUSH_WAIT_MS);
        return flushed;
      },
      (flushed) => (flushed ? null : "Cookie が 1 秒で書き終わらず"),
    );
  } catch (err) {
    console.error("[main] 終了前の保存の書き出しに失敗しました", err);
  }
  // reallyExit は後片付けを通らないので、記録は書き終えてから終える（startupLog は同期で書き足す）
  startupLog(timeline.summary());
  reallyExit.call(process, 0);
}
