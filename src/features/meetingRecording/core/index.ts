// 会議の録音の機能のコアの入口（ほかの機能はここだけを読む）
import os from "node:os";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { menuPlaces } from "@shared/meetingRecording/places";
import { MEETING_RECORDING_DATA_FOLDER, type MeetingRecordingApp, type MeetingRecordingPlace, type MeetingRecordingSpeakers } from "@shared/meetingRecording/types";
import type { Project } from "@shared/projects/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { isInside } from "@/foundation/core/system/paths";
import { Conflict } from "@/foundation/core/errors";
import type { VoiceApi } from "@/features/voice/core/index";
import type { NotesApi } from "@/features/notes/core/index";
import type { GuardApi } from "@/features/guard/core/index";
import { createAfterStop } from "./afterStop";
import { helperApps, helperDiarize, helperExtract, helperMerge, macSupport, type Diarize, type ExtractAudio, type MergeSegments } from "./helpers";
import type { MeetingRecordingHost } from "./host";
import { keyStartPlace, resolvePlace } from "./notePlace";
import { createNoteWriter, placeOfNote } from "./noteWriter";
import { socketRecorderConnect, type RecorderConnect } from "./recorderClient";
import { createRecordingSession } from "./service";
import { createLiveAlerts } from "./liveAlerts";
import { createRecordingStore, summaryOf, untranscribedOf, type RecordingRow } from "./store";
import { meetingRecordingRoutes } from "./routes/meetingRecording";
import { audioPathFor } from "@shared/meetingRecording/transcript";

export type { MeetingRecordingHost } from "./host";

/** 会議の録音が使う下の機能（文字起こしは voice、録音のノートは notes、録音のコマンドの pid は guard） */
export interface MeetingRecordingDeps {
  voice: VoiceApi;
  notes: Pick<NotesApi, "areaFiles" | "commonProject" | "addWriteHold" | "addSaveMerge">;
  guard: Pick<GuardApi, "addProtectedPid" | "removeProtectedPid">;
  project(id: number): Project | undefined;
  /** プロジェクトの一覧（メニューバーの「会議の録音を始める」に並べる） */
  projects(): Project[];
}

/** 本物とテストで違うもの（省けば本物） */
export interface MeetingRecordingEnv {
  /** メインに頼むこと（Electron のないコアだけの起動では null = 録音のボタンを出さない） */
  host: MeetingRecordingHost | null;
  /** 補助コマンドの場所（作れなかった Mac では null） */
  diarizerHelper?: string | null;
  recorderHelper?: string | null;
  connect?: RecorderConnect;
  diarize?: Diarize;
  merge?: MergeSegments;
  extract?: ExtractAudio;
  /** 録る音に選べるアプリ（省けば録音のコマンドに聞く） */
  listApps?: () => Promise<MeetingRecordingApp[]>;
  /** Darwin のリリース（省けば os.release()。null は Mac でない） */
  darwinRelease?: string | null;
}

/** ほかの機能・組み立てに出す API */
export interface MeetingRecordingApi {
  /** 会議の録音中か（/api/status の meeting_recording。npm run install-app が入れ替えを断る） */
  recording(): boolean;
}

/** AI に書かせない間の断りの文（読むのはかまわない） */
const HELD_REASON = "このノートは会議の録音中か、話者を付けている・文字を起こしている途中なので、いまは書き換え・移動・削除ができません（読むのはかまいません）。済んでからにしてください";

export function createMeetingRecording(k: Kernel, deps: MeetingRecordingDeps, env: MeetingRecordingEnv): CoreFeature<MeetingRecordingApi> {
  const folder = path.join(k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER);
  const store = createRecordingStore(k.db);
  const publish = (e: Parameters<typeof k.bus.publish>[0]) => k.bus.publish(e);
  const resolve = (place: RecordingRow["place"]) => resolvePlace(place, { project: deps.project, commonProject: deps.notes.commonProject });
  const writer = createNoteWriter({ store, notes: deps.notes, resolve, publish });
  const alerts = createLiveAlerts({
    folder,
    notify: (title, body) => env.host?.notify(title, body),
    changed: (recorderId) => {
      const row = store.byRecorderId(recorderId);
      if (row) publish({ type: "meeting_recording", recording: summarize(row) });
    },
  });
  /** 画面に出す形（録音中の問いと知らせ・起こせていない区切りの数を足す） */
  const summarize = (row: RecordingRow) =>
    summaryOf(row, { ...(row.state === "recording" ? alerts.of(row.recorder_id) : { question: null, notices: [] }), untranscribed: untranscribedOf(store.ops.metas(row.id)).length });
  // 話者を付けている・遅れた文を書いている録音（アプリの中の更新を待たせる）
  const busy = new Set<number>();
  const support = macSupport(env.darwinRelease !== undefined ? env.darwinRelease : process.platform === "darwin" ? os.release() : null);
  const afterStop = createAfterStop({
    store,
    writer,
    notes: deps.notes,
    resolve,
    diarize: env.diarize ?? helperDiarize(env.diarizerHelper ?? null, path.join(k.paths.dataDir, "models", "diarizer")),
    merge: env.merge ?? helperMerge(env.recorderHelper ?? null),
    extract: env.extract ?? helperExtract(env.recorderHelper ?? null),
    voice: deps.voice,
    summarize,
    folder,
    publish,
    log: k.log,
    busy: (id, on) => {
      const before = busy.size > 0;
      if (on) busy.add(id);
      else busy.delete(id);
      if (before !== busy.size > 0) env.host?.setBusy(busy.size > 0);
    },
  });
  const session = createRecordingSession({
    k,
    store,
    writer,
    afterStop,
    voice: deps.voice,
    notes: deps.notes,
    resolve,
    protectPid: (pid, on) => (on ? deps.guard.addProtectedPid(pid) : deps.guard.removeProtectedPid(pid)),
    host: support.record ? env.host : null,
    canRecount: support.recount,
    connect: env.connect ?? socketRecorderConnect(folder, k.clock, (m) => k.log.warn(m)),
    folder,
    alerts,
    summarize,
    keepSegments: async (row) => {
      // 区切りをノートの隣の「<ノートの名前>-区切り」へ（A67。音声を失わないため。録音のフォルダから外すので、開発版の写しや片付けで消えない）
      const place = resolve(row.place);
      const stem = row.note_path.replace(/\.md$/i, "");
      await deps.notes.areaFiles.place(place.project, place.area, `${stem}-区切り`, path.join(folder, row.recorder_id!));
    },
  });

  // AI に書かせないノート（録音中・止めたあとの続きの間）。ノートと音声の絶対パスを、録音の様子が変わるたびに引き直す
  let held: string[] = [];
  /** 引き直しの回数（重なった引き直しのうち、最後に始めたものだけを使う: 古い様子で上書きしないため） */
  let heldRound = 0;
  const refreshHeld = async () => {
    const round = ++heldRound;
    const paths: string[] = [];
    for (const row of store.unfinished()) {
      try {
        const place = resolve(row.place);
        const dir = await deps.notes.areaFiles.dir(place.project, place.area);
        paths.push(path.join(dir, row.note_path), ...row.audio_files.map((f) => path.join(dir, audioPathFor(row.note_path, f.name))));
      } catch {
        // 置き場所がなくなった（プロジェクトを消した）録音は守れない
      }
    }
    if (round === heldRound) held = paths;
  };
  deps.notes.addWriteHold((target) => (held.some((p) => p === target || isInside(target, p)) ? HELD_REASON : null));
  deps.notes.addSaveMerge((e) => writer.merge(e));
  k.bus.subscribe((e) => {
    if (e.type === "meeting_recording") void refreshHeld();
  });

  /** 話者に名前を付ける（前の名前の「名前: 」を新しい名前にする） */
  async function setNames(row: RecordingRow, names: Record<string, string>): Promise<MeetingRecordingSpeakers> {
    const speakers = row.speakers;
    if (!speakers) throw new Conflict("まだ話者を分けていません");
    const next: Record<string, string> = {};
    for (const label of speakers.labels) {
      const name = names[label]?.trim();
      if (name && name !== label) next[label] = name;
      const from = speakers.names[label] ?? label;
      const to = next[label] ?? label;
      if (from !== to) await writer.apply(row, { kind: "rename", audio: row.audio_files.map((f) => f.name), from, to });
    }
    const updated = store.update(row.id, { speakers: { ...speakers, names: next } });
    if (updated) publish({ type: "meeting_recording", recording: summarize(updated) });
    return summaryOf(updated ?? row).speakers!;
  }

  // ほかのアプリの上でも効くキー・メニューバーの置き場所: 前回の音で、聞かずに録り始める（キーは前回の置き場所。AI に見せない欄は除く）
  const listApps = env.listApps ?? helperApps(env.recorderHelper ?? null);
  const fail = (why: string) => env.host?.notify("会議の録音を始められませんでした", why);
  const startAt = (place: MeetingRecordingPlace) => {
    session.start({ place, source: k.settings.get().meeting_recording_last_source ?? { kind: "none" } }).catch((e: unknown) => fail(errorMessage(e)));
  };
  env.host?.onKeyPressed(() => {
    const got = keyStartPlace(k.settings.get().meeting_recording_last_place, resolve);
    if ("reason" in got) return env.host?.askPlace("会議の録音を始められませんでした", got.reason);
    startAt(got.place);
  });
  env.host?.onStartAt(startAt);

  // メニューバーに並べる置き場所（プロジェクトと前回の置き場所が変わったときだけ送る。メインは名前を持たないので、呼び名もここで付ける）
  let lastPlaces = "";
  const reportPlaces = () => {
    if (!env.host || !support.record) return;
    const places = menuPlaces({ projects: deps.projects(), common: deps.notes.commonProject() !== null, last: k.settings.get().meeting_recording_last_place });
    const text = JSON.stringify(places);
    if (text === lastPlaces) return;
    lastPlaces = text;
    env.host.setPlaces(places);
  };
  k.bus.subscribe((e) => {
    if (e.type === "project" || e.type === "project_deleted" || e.type === "settings") reportPlaces();
  });

  return {
    name: "meetingRecording",
    api: { recording: session.recording },
    routes: [
      meetingRecordingRoutes({
        session,
        get: (id) => store.get(id),
        apps: async () => ({ apps: support.record && env.host ? await listApps() : [] }),
        ofNote: (q) => {
          const project = deps.project(q.project_id);
          const row = project ? store.ofNote(placeOfNote(project, q.area), q.path)[0] : undefined;
          return { recording: row ? summarize(row) : null };
        },
        setNames,
        rediarize: (row, counts) => {
          if (row.state === "recording" || row.state === "processing" || row.state === "diarizing") throw new Conflict("録音中か、話者を付けている途中です");
          void afterStop.diarize(row, counts);
          return summarize(store.get(row.id) ?? row);
        },
        retranscribe: (row) => {
          if (row.state !== "done" && row.state !== "no_speakers") throw new Conflict("録音中か、話者を付けている途中です");
          if (untranscribedOf(store.ops.metas(row.id)).length === 0) throw new Conflict("起こし直す所がありません");
          void afterStop.retranscribe(row).catch((e: unknown) => k.log.warn(`会議の録音 ${row.id} を起こし直せませんでした`, e));
          return summarize(store.get(row.id) ?? row);
        },
        openPrivacy: (pane) => {
          if (!env.host) throw new Conflict("この起動では会議の録音を使えません");
          env.host.openPrivacy(pane);
        },
        summarize,
        settled: (body) => {
          const project = deps.project(body.project_id);
          if (project) writer.settle(placeOfNote(project, body.area), body.path, body.fingerprint);
        },
        opsAfter: (q) => {
          const project = deps.project(q.project_id);
          return project ? writer.after(placeOfNote(project, q.area), q.path, q.fingerprint) : { ops: null, to: null };
        },
      }),
    ],
    start: () => {
      reportPlaces();
      void session.resume().then(refreshHeld, (e: unknown) => k.log.warn("会議の録音の続きを流せませんでした", e));
    },
    stop: () => session.close(),
  };
}
