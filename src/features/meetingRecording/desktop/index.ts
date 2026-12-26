// 会議の録音のメインの部品（src/app/desktop が並べる）: 録音のコマンドを起こす（recorderLauncher.ts）・メインからもつなぐ（recorderLink.ts）・終わり方ごとの扱い・
// メニューバーの行（menubar.ts）・ほかのアプリの上でも効くキー・コアが止まったときの知らせ。録音を始める判断・ノート・文字起こしはコア
import path from "node:path";
import { app, dialog, shell } from "electron";
import { errorMessage } from "@shared/foundation/errors";
import { createSignal } from "@shared/foundation/signal";
import { meetingRecordingHotkeyOf } from "@shared/meetingRecording/hotkey";
import { MEETING_RECORDING_DATA_FOLDER, type MeetingRecordingSpawnRequest, type MeetingRecordingSpawnResult } from "@shared/meetingRecording/types";
import { systemClock } from "@/foundation/core/clock";
import type { CoreProcess } from "@/foundation/desktop/app/coreProcess";
import { RECORDER_HELPER } from "@/foundation/desktop/app/environment";
import { notifyFromMain } from "@/foundation/desktop/app/notifications";
import { signalProcess } from "@/foundation/desktop/app/processes";
import type { QuitReason } from "@/foundation/desktop/app/quitConfirm";
import { startupLog } from "@/foundation/desktop/app/startupLog";
import { defineDesktopPart } from "@/foundation/desktop/parts";
import { holdAskingFor } from "./holdAsking";
import { createHotkey } from "./hotkey";
import { createRecordingMenubar } from "./menubar";
import { TRANSCRIPTION_STOPPED_TEXT } from "./menuModel";
import { createRecorderLink, type RecorderLink } from "./recorderLink";
import { startRecorder } from "./recorderLauncher";
import { elapsedOf, PRIVACY_URLS, recorderQuitAction, recordingQuitQuestion, spawnErrorText, type RecorderSession } from "./recorderModel";

/** 止めて最後の区切りを書き終えるのを待つ上限（終了の片付けの 5 秒に収める） */
const STOP_WAIT_MS = 3000;
/** 終える前に頼まれた仕事が済むのを待つ間（ウィンドウは隠れている）に、録り始めさせない理由 */
const QUITTING_TEXT = "Kickoff を終了するところなので、会議の録音を始められません";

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
  /** 録り始めさせない理由（アプリの中の更新を入れ始めた・控えに戻している・終えるのを待っている。持ち主ごとに分け、片方が外してももう片方は残す） */
  const startBlocks = new Map<"updates" | "restore" | "quit", string>();
  let spawning = false;
  /** 起こし終えたのを待つ（起こしていなければ済んでいる） */
  let spawned: Promise<unknown> = Promise.resolve();
  let busy = false;
  /** コアが停止のあとの仕事（話者分離など）をしている間。コアが落ちたら仕事も止まるので false に戻す */
  let coreBusy = false;
  const busyChanged = createSignal<boolean>();

  const session = (): RecorderSession | null => link?.session() ?? null;
  const menubar = createRecordingMenubar({
    state: () => {
      const s = session();
      return { session: s, place: s && place?.id === s.id ? place.label : null, coreDown, spawning };
    },
    stop: () => requestStop(),
    continueRecording: () => void link?.send({ type: "continue" }),
    openPrivacy: () => openPrivacy("system_audio"),
    // 始めるかの判断（音・方法の準備）はコア。できなければコアが Mac の通知で知らせる
    startAt: (chosen) => {
      if (!session() && !spawning && !refused()) core?.emit("meetingRecording.startAt", chosen);
    },
  });

  const changed = () => {
    const s = session();
    if (!s && !spawning) place = null;
    // 録音のコマンドが動いている間（起こしている・録っている・まとめている）と、コアが話者を分けている間は、アプリの中の更新を待たせる
    const next = s !== null || spawning || coreBusy;
    if (next !== busy) {
      busy = next;
      busyChanged.emit(busy);
    }
    menubar.changed(s?.phase === "recording");
  };

  /** コアが止まったかを覚える（変わったら true。知らせと描き直しは呼ぶ側） */
  const setCoreDown = (down: boolean): boolean => {
    if (down === coreDown) return false;
    coreDown = down;
    return true;
  };

  /** 終えるのを待つ間は、メニューバーとキーからも始めない（コアもチャットを止めていて、準備を始めさせないため）。断ったら知らせる */
  const refused = (): boolean => {
    const reason = startBlocks.get("quit");
    if (reason) notifyFromMain("会議の録音", reason);
    return reason !== undefined;
  };

  /** 終えるつもりの利用者に聞こえないところで、録り続けない・録り始めない（起こしている途中のものは、起き終えたら止める） */
  const beforeHold = async () => {
    startBlocks.set("quit", QUITTING_TEXT);
    if (recorderQuitAction("user", session()) === "stop") await stopped();
    await spawned;
    // 起き終えるまでに開き直していたら、そのまま録らせる
    if (startBlocks.has("quit") && recorderQuitAction("user", session()) === "stop") await stopped();
  };

  /** コアの頼みで録音のコマンドを起こし、録り始めたのを受けるまで待つ（録音は同時に 1 つ） */
  async function spawnRecorder(request: MeetingRecordingSpawnRequest): Promise<MeetingRecordingSpawnResult> {
    const [startBlock] = startBlocks.values();
    if (startBlock) return { ok: false, error: startBlock };
    if (!link) return { ok: false, error: "会議の録音はこの環境では使えません" };
    if (spawning || session()) return { ok: false, error: spawnErrorText("already_running") };
    spawning = true;
    changed();
    try {
      const starting = startRecorder({
        helper: RECORDER_HELPER,
        dir: dir(),
        request,
        dev,
        link,
        clock: systemClock,
        log: startupLog,
        launched: () => (place = { id: request.id, label: request.place }),
      });
      spawned = starting.catch(() => {});
      return await starting;
    } finally {
      spawning = false;
      changed();
    }
  }

  /** 録音を止めるよう頼む（メニューバー・キー。止めたことは録音のコマンドの知らせで分かる） */
  const requestStop = () => {
    if (!link?.send({ type: "stop" })) startupLog("会議の録音のコマンドとつながっていないので、止められませんでした");
  };

  /** 録音を止め、最後の区切りを書き終えるまで待つ */
  const stopped = async () => {
    requestStop();
    await link?.until((x) => x?.phase !== "recording", STOP_WAIT_MS);
  };

  /** 終わり方ごとの扱い（recorderQuitAction）。止めるときは、最後の区切りを書き終えるまで待ってから閉じる（待ちきれなくても、メインがいなくなれば録音のコマンドが自分で止まる） */
  async function closing(reason: QuitReason) {
    const s = session();
    const action = recorderQuitAction(reason, s);
    if (action !== "none") startupLog(`会議の録音: 終わり方 ${reason} → ${action}`);
    if (action === "stop") await stopped();
    if (action === "terminate" && s) signalProcess({ pid: s.pid, group: false }, "SIGTERM");
    if (action === "terminate") await link?.until((x) => x?.phase !== "recording", STOP_WAIT_MS);
    link?.detach();
  }

  /** ほかのアプリの上でも効くキー: 録っていれば止め、録っていなければコアに頼む（前回の置き場所で始めるかはコアが決める） */
  const pressed = () => {
    const s = session();
    if (s?.phase === "recording") return requestStop();
    if (s || spawning || refused()) return;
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
        beforeHold,
        onReopen: () => void startBlocks.delete("quit"),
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
        if (n.openMenu) menubar.openMenu();
      });
      next.on("meetingRecording.openPrivacy", (pane) => openPrivacy(pane));
      next.on("meetingRecording.places", (value) => menubar.setPlaces(value));
      next.onState((state) => {
        const failed = state === "failed";
        // コアが落ちたら、コアの停止のあとの仕事も止まる
        const busyEnded = failed && coreBusy;
        if (busyEnded) coreBusy = false;
        const downChanged = setCoreDown(failed);
        if (downChanged && failed && session()?.phase === "recording") notifyFromMain("会議の録音", TRANSCRIPTION_STOPPED_TEXT);
        // 描き直しは 1 回（busy が変われば changed が描き直す）
        if (busyEnded) changed();
        else if (downChanged) menubar.redraw();
      });
    },
  });

  /** いま録っているか（起動の初めは、動いている録音のコマンドにつないでから答える） */
  const recordingNow = async (): Promise<boolean> => Boolean(await link?.connect()) && session()?.phase === "recording";

  return {
    part,
    /** メニューバーに足す行（notifications の MenubarContribution の形。src/app/desktop が渡す） */
    menubar: menubar.contribution,
    /** 録音のコマンドが動いているか（アプリの中の更新の待ち）と、その変わり目（やめるときは返り値を呼ぶ） */
    busy: () => busy,
    /** 起動できないときの問いを、いまは出さないか */
    holdAsking: () => holdAskingFor(link),
    onBusy: (fn: (busy: boolean) => void): (() => void) => busyChanged.subscribe(fn),
    /** 録り始めさせない理由（アプリの中の更新を入れ始めたら「更新を入れています」。null で owner の分を外す） */
    setStartBlock(owner: "updates" | "restore", reason: string | null) {
      if (reason === null) startBlocks.delete(owner);
      else startBlocks.set(owner, reason);
    },
    /**
     * 起動のときにコアを起こせなかった。会議の録音中なら Kickoff を終えず、メインを止めない出し方（Mac の通知と待たないダイアログ）で知らせ、
     * メニューバーの経過と「止める」を残して true を返す（録音中でなければ false = いつものとおり終える）
     */
    async holdWithoutCore(message: string): Promise<boolean> {
      if (!(await recordingNow())) return false;
      // 文字起こしが止まったことはダイアログに書くので、コアが落ちたときの知らせは重ねない
      setCoreDown(true);
      menubar.redraw();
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
