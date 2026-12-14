// 会議の録音のメインの部品（src/app/desktop が並べる）: 録音のコマンドを起こして切り離す・メインからもつなぐ・終わり方ごとの扱い・
// メニューバーの行・ほかのアプリの上でも効くキー・コアが止まったときの知らせ。録音を始める判断・ノート・文字起こしはコア
import path from "node:path";
import { app, dialog, shell } from "electron";
import { errorMessage } from "@shared/foundation/errors";
import { meetingRecordingHotkeyOf } from "@shared/meetingRecording/hotkey";
import {
  MEETING_RECORDING_DATA_FOLDER,
  type MeetingRecordingMenuPlace,
  type MeetingRecordingSpawnRequest,
  type MeetingRecordingSpawnResult,
} from "@shared/meetingRecording/types";
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { systemClock, type TimerHandle } from "@/foundation/core/clock";
import type { CoreProcess } from "@/foundation/desktop/app/coreProcess";
import { RECORDER_HELPER } from "@/foundation/desktop/app/environment";
import { notifyFromMain } from "@/foundation/desktop/app/notifications";
import type { QuitReason } from "@/foundation/desktop/app/quitConfirm";
import { startupLog } from "@/foundation/desktop/app/startupLog";
import { defineDesktopPart } from "@/foundation/desktop/parts";
import { createHotkey } from "./hotkey";
import { RECORDING_MENU_IDS, recordingMenuItems, startKeyOf, TRANSCRIPTION_STOPPED_TEXT } from "./menuModel";
import { createRecorderLink, type RecorderLink } from "./recorderLink";
import { launchRecorder, recorderFailure } from "./recorderLauncher";
import { elapsedOf, PRIVACY_URLS, recorderQuitAction, recordingQuitQuestion, spawnErrorText, type RecorderSession } from "./recorderModel";

/** 止めて最後の区切りを書き終えるのを待つ上限（終了の片付けの 5 秒に収める） */
const STOP_WAIT_MS = 3000;
/** 起こしてから録り始めるまで待つ上限（初めての録音は、録り始める前にマイクの許可のダイアログを待つ） */
const SPAWN_WAIT_MS = 180_000;
/** 起こしたあと、ソケットができたかを見直す間 */
const SPAWN_POLL_MS = 200;
/** 録っている間、メニューバーの経過を描き直す間 */
const TICK_MS = 1000;

export function createMeetingRecordingDesktop() {
  const dev = !app.isPackaged;
  // 保存先は起動の初めに決まるので、使うときに読む
  const dir = () => path.join(app.getPath("userData"), MEETING_RECORDING_DATA_FOLDER);
  let core: CoreProcess | null = null;
  let link: RecorderLink | null = null;
  /** どこに録っているか（コアが起こすときに渡す。メインを作り直したあとは分からないので出さない） */
  let place: { id: string; label: string } | null = null;
  /** コアが止まって作り直されない（起動のときに起こせなかったときも） */
  let coreDown = false;
  /** メニューバーの「会議の録音を始める」に並べる置き場所（コアが送る。届くまでは空 = 出さない） */
  let places: MeetingRecordingMenuPlace[] = [];
  /** 録り始めさせない理由（アプリの中の更新を入れ始めた。null = 始められる） */
  let startBlock: string | null = null;
  let spawning = false;
  let tick: TimerHandle | null = null;
  let menubarChanged = () => {};
  /** メニューバーのメニューを開く（補助コマンドを起こすときに notifications が渡す） */
  let openMenubar = () => {};
  let busy = false;
  /** コアが停止のあとの仕事（話者分離など）をしている間。コアが落ちたら仕事も止まるので false に戻す */
  let coreBusy = false;
  const busyListeners = new Set<(busy: boolean) => void>();

  const session = (): RecorderSession | null => link?.session() ?? null;

  const changed = () => {
    const s = session();
    if (s?.phase === "recording" && !tick) tick = systemClock.setInterval(() => menubarChanged(), TICK_MS);
    if (s?.phase !== "recording" && tick) {
      systemClock.clearInterval(tick);
      tick = null;
    }
    if (!s && !spawning) place = null;
    // 録音のコマンドが動いている間（起こしている・録っている・まとめている）と、コアが話者を分けている間は、アプリの中の更新を待たせる
    const next = s !== null || spawning || coreBusy;
    if (next !== busy) {
      busy = next;
      for (const fn of busyListeners) fn(busy);
    }
    menubarChanged();
  };

  const setCoreDown = (down: boolean) => {
    if (down === coreDown) return;
    coreDown = down;
    if (down && session()?.phase === "recording") notifyFromMain("会議の録音", TRANSCRIPTION_STOPPED_TEXT);
    menubarChanged();
  };

  /** コアの頼みで録音のコマンドを起こし、録り始めたのを受けるまで待つ（録音は同時に 1 つ） */
  async function spawnRecorder(request: MeetingRecordingSpawnRequest): Promise<MeetingRecordingSpawnResult> {
    if (startBlock) return { ok: false, error: startBlock };
    if (!link) return { ok: false, error: "会議の録音はこの環境では使えません" };
    if (spawning || session()) return { ok: false, error: spawnErrorText("already_running") };
    spawning = true;
    changed();
    try {
      const launched = await launchRecorder({ helper: RECORDER_HELPER, dir: dir(), id: request.id, source: request.source, watch: request.watch, dev });
      place = { id: request.id, label: request.place };
      let exited = false;
      void launched.exited.then(() => (exited = true));
      const deadline = systemClock.now() + SPAWN_WAIT_MS;
      while (!exited && systemClock.now() < deadline) {
        if ((await link.connect()) && link.session()?.id === request.id) return { ok: true, pid: launched.pid };
        await systemClock.sleep(SPAWN_POLL_MS);
      }
      // 待ちきれなければ止める（ソケットを開く前なので、ふつうの SIGTERM で終わる）
      if (!exited) {
        try {
          process.kill(launched.pid, "SIGTERM");
        } catch {
          // もう終わっている
        }
        return { ok: false, error: "会議の録音のコマンドが応答しませんでした" };
      }
      const code = await recorderFailure(dir(), request.id);
      return { ok: false, error: code ? spawnErrorText(code) : "会議の録音のコマンドが始めてすぐに終わりました" };
    } catch (e) {
      startupLog(`会議の録音のコマンドを起こせません: ${errorMessage(e)}`);
      return { ok: false, error: errorMessage(e) };
    } finally {
      spawning = false;
      changed();
    }
  }

  /** 録音を止めるよう頼む（メニューバー・キー。止めたことは録音のコマンドの知らせで分かる） */
  const requestStop = () => {
    if (!link?.send({ type: "stop" })) startupLog("会議の録音のコマンドとつながっていないので、止められませんでした");
  };

  /** 終わり方ごとの扱い（recorderQuitAction）。止めるときは、最後の区切りを書き終えるまで待ってから閉じる（待ちきれなくても、メインがいなくなれば録音のコマンドが自分で止まる） */
  async function closing(reason: QuitReason) {
    const s = session();
    const action = recorderQuitAction(reason, s);
    if (action !== "none") startupLog(`会議の録音: 終わり方 ${reason} → ${action}`);
    if (action === "stop") requestStop();
    if (action === "terminate" && s) {
      try {
        process.kill(s.pid, "SIGTERM");
      } catch {
        // もう終わっている
      }
    }
    if (action === "stop" || action === "terminate") await link?.until((x) => x?.phase !== "recording", STOP_WAIT_MS);
    link?.detach();
  }

  /** ほかのアプリの上でも効くキー: 録っていれば止め、録っていなければコアに頼む（前回の置き場所で始めるかはコアが決める） */
  const pressed = () => {
    const s = session();
    if (s?.phase === "recording") return requestStop();
    if (s || spawning) return;
    core?.emit("meetingRecording.keyPressed", null);
  };
  const openPrivacy = (pane: keyof typeof PRIVACY_URLS) => void shell.openExternal(PRIVACY_URLS[pane]).catch((e: unknown) => startupLog(`システム設定を開けません: ${errorMessage(e)}`));
  const hotkey = createHotkey({ onPress: pressed, log: startupLog, notify: notifyFromMain });

  const part = defineDesktopPart({
    name: "meetingRecording",
    hostMethods: { "meetingRecording.spawn": (request) => spawnRecorder(request) },
    quitChecks: [
      {
        name: "meetingRecording",
        // 録音中かはメインが自分で知っているので、コアに聞けなくても聞く
        ask: async () => {
          const s = session();
          return s?.phase === "recording" ? recordingQuitQuestion(elapsedOf(s, systemClock.now())) : null;
        },
        closing,
      },
    ],
    // メインを作り直したあと（開発版の作り直し・落ちたあとの起動）も、動いている録音のコマンドにつなぎ直す
    start() {
      link = createRecorderLink({ dir: dir(), clock: systemClock, log: startupLog, onChange: changed });
      void link.connect();
    },
    connectCore(next) {
      core = next;
      next.on("meetingRecording.hotkey", (value) => hotkey.set(meetingRecordingHotkeyOf(value, dev)));
      next.on("meetingRecording.busy", (value) => {
        coreBusy = value;
        changed();
      });
      next.on("meetingRecording.notice", (n) => {
        notifyFromMain(n.title, n.body);
        if (n.openMenu) openMenubar();
      });
      next.on("meetingRecording.openPrivacy", (pane) => openPrivacy(pane));
      next.on("meetingRecording.places", (value) => {
        places = value;
        menubarChanged();
      });
      next.onState((state) => {
        if (state === "failed" && coreBusy) {
          coreBusy = false;
          changed();
        }
        setCoreDown(state === "failed");
      });
    },
  });

  return {
    part,
    /** メニューバーに足す行（notifications の MenubarContribution の形。src/app/desktop が渡す） */
    menubar: {
      source: "meetingRecording",
      items: (): MenubarHelperMenuItem[] => {
        const s = session();
        return recordingMenuItems({ session: s, now: systemClock.now(), place: s && place?.id === s.id ? place.label : null, coreDown, spawning, places });
      },
      select(id: string) {
        if (id === RECORDING_MENU_IDS.stop) return requestStop();
        if (id === RECORDING_MENU_IDS.continue) return void link?.send({ type: "continue" });
        if (id === RECORDING_MENU_IDS.privacy) return openPrivacy("system_audio");
        // 置き場所を選んだ: 始めるかの判断（音・方法の準備）はコア。できなければコアが Mac の通知で知らせる
        const chosen = places.find((p) => p.key === startKeyOf(id));
        if (chosen && !session() && !spawning) core?.emit("meetingRecording.startAt", chosen.place);
      },
      watch(fn: () => void, openMenu: () => void) {
        menubarChanged = fn;
        openMenubar = openMenu;
      },
    },
    /** 録音のコマンドが動いているか（アプリの中の更新の待ち）と、その変わり目（やめるときは返り値を呼ぶ） */
    busy: () => busy,
    onBusy(fn: (busy: boolean) => void): () => void {
      busyListeners.add(fn);
      return () => void busyListeners.delete(fn);
    },
    /** 録り始めさせない理由（アプリの中の更新を入れ始めたら「更新を入れています」。null で戻す） */
    setStartBlock(reason: string | null) {
      startBlock = reason;
    },
    /**
     * 起動のときにコアを起こせなかった。会議の録音中なら Kickoff を終えず、メインを止めない出し方（Mac の通知と待たないダイアログ）で知らせ、
     * メニューバーの経過と「止める」を残して true を返す（録音中でなければ false = いつものとおり終える）
     */
    async holdWithoutCore(message: string): Promise<boolean> {
      if (!(await link?.connect()) || session()?.phase !== "recording") return false;
      // 文字起こしが止まったことはダイアログに書くので、setCoreDown の知らせは重ねない
      coreDown = true;
      menubarChanged();
      notifyFromMain("Kickoff のコアを起動できません", "会議の録音は続いています。メニューバーの Kickoff から止められます");
      void dialog.showMessageBox({
        type: "warning",
        message: "Kickoff のコアを起動できません",
        detail: `${message}\n\n${TRANSCRIPTION_STOPPED_TEXT}。メニューバーの Kickoff から会議の録音を止めたあと、Kickoff を開き直してください。`,
        buttons: ["OK"],
      });
      return true;
    },
  };
}
