// 新しい版を確かめて入れる仕組み（electron-updater の上の殻。様子の移り変わりは updateModel.ts）。
// 起動して少しあとと 1 時間ごとに確かめ、見つけたら裏でダウンロードする。ウィンドウ・ダイアログ・通知は出さず、様子を画面へ知らせる（⚙ の印と設定の更新の知らせ）。
// ［更新して開き直す］では、保存していない書きかけを確かめてから入れる。作業中のチャットか会議の録音があれば、なくなるまで待ってから入れる（数え方は install-app と同じ /api/status の agents.running）
import { errorMessage } from "@shared/foundation/errors";
import type { LeaveEnd } from "@/foundation/desktop/leave/leaveSession";
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import type { UpdatePrefs, UpdateState } from "@shared/updates/types";
import { blocksCheck, updateVersionOf } from "@shared/updates/state";
import { nextUpdateState, type UpdateEvent } from "./updateModel";

/** 起動してから最初に確かめるまで（起動の重さと重ねない） */
export const FIRST_CHECK_MS = 30_000;
/** 確かめる間隔 */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** 手で確かめたとき「確認中…」を出しておく短さ（すぐ消えると、確かめたのか分からない） */
export const MIN_CHECKING_MS = 500;

/** 入れている間、入力を止めて出しておく文 */
const INSTALLING_TEXT = "更新しています…";

/** electron-updater の autoUpdater のうち使う所（テストは偽物を渡す） */
export interface UpdaterPort {
  /** 版の一覧を読む（新しい版があれば updateInfo の版。動かない版では null） */
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>;
  downloadUpdate(): Promise<unknown>;
  /** 入れて開き直す（Squirrel が印鑑を確かめ、違えば error が届いてアプリは終わらない） */
  quitAndInstall(): void;
  on(event: "download-progress", fn: (progress: { percent: number }) => void): unknown;
  on(event: "update-downloaded", fn: (info: { version: string }) => void): unknown;
  on(event: "error", fn: (error: Error) => void): unknown;
}

export interface UpdateControllerDeps {
  port: UpdaterPort;
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout" | "sleep">;
  /** 更新の設定（読めなければ null） */
  prefs(): Promise<UpdatePrefs | null>;
  /** いま作業中のチャットの数と、その変わり目（やめるときは返り値を呼ぶ） */
  running(): number;
  onRunning(fn: (running: number) => void): () => void;
  /** 会議の録音のコマンドが動いているかと、その変わり目 */
  recording(): boolean;
  onRecording(fn: (recording: boolean) => void): () => void;
  /** 保存していない書きかけを確かめる（ask = 聞く / quiet = 聞かずに見て、消えるものがあれば進まない）。ok なら入力は止めたまま */
  confirmLeave(how: "ask" | "quiet"): Promise<LeaveEnd>;
  /** 全部のウィンドウの書きかけを控えに残させる（入れるとウィンドウは壊れるので、その前に済ませる）。残し終えたか */
  keepDrafts(): Promise<boolean>;
  publish(state: UpdateState): void;
  log(message: string): void;
}

export function createUpdateController(deps: UpdateControllerDeps) {
  let state: UpdateState = { kind: "idle" };
  let timer: TimerHandle | null = null;
  let checking: Promise<void> | null = null;
  /** 待つのをやめるときに呼ぶもの（作業中のチャットと会議の録音の見張り） */
  let offWait: (() => void)[] = [];
  /** 済んだ書きかけの確かめ（入力は止めたまま。入れられなかったら戻す。確かめていなければ null） */
  let leave: Extract<LeaveEnd, { ok: true }> | null = null;
  const stopWaiting = () => {
    for (const off of offWait) off();
    offWait = [];
  };

  const apply = (event: UpdateEvent) => {
    const next = nextUpdateState(state, event);
    if (next === state) return;
    const before = state.kind;
    state = next;
    deps.publish(state);
    if (state.kind === "downloading" && before !== "downloading") void download();
    if (state.kind === "waiting" && before !== "waiting") waitForWork();
    if (state.kind === "confirming") void confirmLeave(state.quiet ? "quiet" : "ask");
    if (state.kind === "installing") void install();
  };

  async function download() {
    try {
      await deps.port.downloadUpdate();
    } catch (e) {
      deps.log(`新しい版をダウンロードできませんでした: ${(e as Error).message}`);
      apply({ type: "downloadFailed" });
    }
  }

  /** 作業中のチャットと会議の録音の変わり目を見る */
  function waitForWork() {
    stopWaiting();
    offWait = [deps.onRunning((n) => apply({ type: "runningChanged", running: n })), deps.onRecording((r) => apply({ type: "recordingChanged", recording: r }))];
  }

  /** 書きかけを確かめ、控えを残させてから、作業と録音をもう一度見て、入れるか待つ */
  async function confirmLeave(how: "ask" | "quiet") {
    stopWaiting();
    const end = await deps.confirmLeave(how).catch((e: unknown): LeaveEnd => {
      deps.log(`書きかけを確かめられませんでした: ${errorMessage(e)}`);
      return { ok: false };
    });
    if (!end.ok) return apply({ type: "leaveRefused" });
    end.setHoldText(INSTALLING_TEXT);
    leave = end;
    const kept = await deps.keepDrafts();
    apply(kept ? { type: "leaveCleared", running: deps.running(), recording: deps.recording() } : { type: "draftsNotKept" });
    if (state.kind !== "installing") letInput();
  }

  function letInput() {
    leave?.release();
    leave = null;
  }

  async function install() {
    deps.log(`新しい版 ${updateVersionOf(state)} を入れて開き直します`);
    // 待つほうへ戻ることがあるので、入れると決まってから捨てる
    await leave?.discard();
    deps.port.quitAndInstall();
  }

  async function runCheck(manual: boolean) {
    const startedAt = deps.clock.now();
    const prefs = await deps.prefs().catch(() => null);
    // 自動の確かめは、設定を読めない（コアが動いていない）・切ってあるときは見送る
    if (!manual && !prefs?.autoCheck) return;
    apply({ type: "checkStarted", manual });
    let event: UpdateEvent;
    try {
      const result = await deps.port.checkForUpdates();
      event = result?.isUpdateAvailable ? { type: "found", version: result.updateInfo.version, manual, skipped: prefs?.skippedVersion ?? null } : { type: "notFound", manual };
    } catch (e) {
      deps.log(`新しい版を確かめられませんでした: ${(e as Error).message}`);
      event = { type: "checkFailed", manual };
    }
    if (manual) await deps.clock.sleep(Math.max(0, MIN_CHECKING_MS - (deps.clock.now() - startedAt)));
    apply(event);
  }

  /** 確かめる（同時には 1 つ。ダウンロード中・入れるのを待っている間は確かめない） */
  function check(manual: boolean): Promise<void> {
    if (blocksCheck(state)) return Promise.resolve();
    checking ??= runCheck(manual).finally(() => (checking = null));
    return checking;
  }

  const schedule = (ms: number) => {
    timer = deps.clock.setTimeout(() => {
      void check(false);
      schedule(CHECK_INTERVAL_MS);
    }, ms);
  };

  deps.port.on("download-progress", (p) => apply({ type: "progress", percent: p.percent }));
  deps.port.on("update-downloaded", (info) => apply({ type: "downloaded", version: info.version }));
  // 確かめ・ダウンロードの失敗は呼び出しの失敗で受ける。ここで受けるのは、入れるときの Squirrel の確かめの失敗（にせもの・置き場所に書けない）
  deps.port.on("error", (e) => {
    deps.log(`更新の仕組みが失敗しました: ${e.message}`);
    if (state.kind !== "installing") return;
    apply({ type: "installFailed" });
    void leave?.undo().finally(letInput);
  });

  return {
    state: () => state,
    start() {
      if (timer === null) schedule(FIRST_CHECK_MS);
    },
    check,
    /** ［更新して開き直す］: 書きかけを確かめ、作業中のチャットか会議の録音があれば、なくなったら入れる */
    requestInstall: () => apply({ type: "installRequested" }),
    cancelInstall() {
      stopWaiting();
      apply({ type: "installCancelled" });
    },
    skip: () => apply({ type: "skipped" }),
    stop() {
      deps.clock.clearTimeout(timer);
      timer = null;
      stopWaiting();
    },
  };
}

export type UpdateController = ReturnType<typeof createUpdateController>;
