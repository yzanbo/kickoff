// 会議の録音の機能のコアの入口（ほかの機能はここだけを読む）
import os from "node:os";
import path from "node:path";
import { firstAnswer } from "@shared/foundation/firstAnswer";
import { MEETING_RECORDING_DATA_FOLDER, type MeetingRecordingApp } from "@shared/meetingRecording/types";
import { noteWaitText } from "@shared/meetingRecording/noteRecordings";
import { relocatedRecordingPaths } from "@shared/meetingRecording/relocate";
import { audioPathFor } from "@shared/meetingRecording/transcript";
import type { NoteArea } from "@shared/notes/areas";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { Conflict } from "@/foundation/core/errors";
import type { ChatApi } from "@/features/chat/core/index";
import type { VoiceApi } from "@/features/voice/core/index";
import type { NotesApi } from "@/features/notes/core/index";
import type { GuardApi } from "@/features/guard/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { SettingsApi } from "@/features/settings/core/index";
import type { StorageApi } from "@/features/storage/core/index";
import { createRecordingHolds } from "./holds";
import { expectedRecordings, noteCompanionSource } from "./noteFollow";
import { createAfterStop } from "./afterStop";
import { helperApps, helperDiarize, helperExtract, helperMerge, macSupport, type Diarize, type ExtractAudio, type MergeSegments } from "./helpers";
import type { MeetingRecordingHost } from "./host";
import { connectKeyAndMenu } from "./keyAndMenu";
import { RECORDING_FIXED_FOLDER, placeOfNote, projectIdOfPlace, resolvePlace } from "./notePlace";
import { createNoteWriter } from "./noteWriter";
import { socketRecorderConnect, type RecorderConnect } from "./recorderClient";
import { createRecordingSession } from "./service";
import { createLiveAlerts } from "./liveAlerts";
import { renameSpeakers } from "./speakerNames";
import { createRecordingStore, summaryOf, untranscribedOf, type RecordingRow } from "./store";
import { meetingRecordingRoutes } from "./routes/meetingRecording";
import { registerDiarizerStorage } from "./storageSource";

export type { MeetingRecordingHost } from "./host";

// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { hasRecordings, moveRecordingPaths, oldRecordings } from "./folderMove";

/** 会議の録音が使う下の機能（文字起こしは voice、録音のノートは notes、録音のコマンドの pid は guard） */
export interface MeetingRecordingDeps {
  /** 使用容量の登録先 */
  storage: StorageApi;
  voice: VoiceApi;
  notes: Pick<NotesApi, "areaFiles" | "commonProject" | "addWriteHold" | "addSaveMerge" | "addCompanions" | "addFixedFolder" | "addRelocator">;
  guard: Pick<GuardApi, "addProtectedPid" | "removeProtectedPid">;
  /** プロジェクトの引き当て・一覧（メニューバーの「会議の録音を始める」に並べる）と、録音中のノートのあるプロジェクトの削除・ノートのフォルダの変更を断る登録先 */
  projects: Pick<ProjectsApi, "store" | "groups" | "addFolderLock">;
  /** ノートの親フォルダ・共通のノートのフォルダの設定の変更を、録音中は断る */
  settings: Pick<SettingsApi, "onUpdate">;
  /** 止めたあとの続きが済むまで、ノートのチャットに送る指示を待たせる登録先と、済んだときの見直し */
  chat: Pick<ChatApi, "provideNoteGate"> & { runner: Pick<ChatApi["runner"], "recheckNote"> };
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
  /** 話者分離のコマンドを動かすと Mac が作るキャッシュ（省けば ~/Library/Caches/kickoff-diarizer） */
  diarizerCache?: string;
  /** Darwin のリリース（省けば os.release()。null は Mac でない） */
  darwinRelease?: string | null;
}

/** ほかの機能・組み立てに出す API */
export interface MeetingRecordingApi {
  /** 会議の録音中か（/api/status の meeting_recording。npm run install-app が入れ替えを断る） */
  recording(): boolean;
  /** 新しい録音を始めさせないプロジェクトを答える関数を足す（理由を返すと断る。止まった録音の続きは断らない） */
  addStartHold(hold: (projectId: number) => string | null): void;
}

export function createMeetingRecording(k: Kernel, deps: MeetingRecordingDeps, env: MeetingRecordingEnv): CoreFeature<MeetingRecordingApi> {
  const folder = path.join(k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER);
  const modelsDir = path.join(k.paths.dataDir, "models", "diarizer");
  const store = createRecordingStore(k.db);
  const projectOf = (id: number) => deps.projects.store.get(id);
  const publish = (e: Parameters<typeof k.bus.publish>[0]) => k.bus.publish(e);
  const resolve = (place: RecordingRow["place"]) => resolvePlace(place, { project: projectOf, commonProject: deps.notes.commonProject });
  const writer = createNoteWriter({ store, notes: deps.notes, resolve, publish });
  const alerts = createLiveAlerts({
    folder,
    notify: (title, body) => env.host?.notify(title, body),
    changed: (recorderId) => publishRow(store.byRecorderId(recorderId)),
  });
  /** 画面に出す形（録音中の問いと知らせ・起こせていない区切りの数を足す） */
  const summarize = (row: RecordingRow) =>
    summaryOf(row, { ...(row.state === "recording" ? alerts.of(row.recorder_id) : { question: null, notices: [] }), untranscribed: untranscribedOf(store.ops.metas(row.id)).length, diarizing_since: afterStop.diarizingSince(row) });
  /** 録音の様子を画面へ（SSE の meeting_recording。null は何もしない） */
  const publishRow = (row: RecordingRow | null) => {
    if (row) publish({ type: "meeting_recording", recording: summarize(row) });
  };
  /** ノートの欄の問い合わせ（プロジェクトの ID と欄）から、録音の置き場所（プロジェクトがなければ null） */
  const placeOfQuery = (q: { project_id: number; area: NoteArea }) => {
    const project = projectOf(q.project_id);
    return project ? placeOfNote(project, q.area) : null;
  };
  // 話者を付けている・遅れた文を書いている録音（アプリの中の更新を待たせる）
  const busy = new Set<number>();
  const support = macSupport(env.darwinRelease !== undefined ? env.darwinRelease : process.platform === "darwin" ? os.release() : null);
  const afterStop = createAfterStop({
    store,
    writer,
    notes: deps.notes,
    resolve,
    diarize: env.diarize ?? helperDiarize(env.diarizerHelper ?? null, modelsDir),
    merge: env.merge ?? helperMerge(env.recorderHelper ?? null),
    extract: env.extract ?? helperExtract(env.recorderHelper ?? null),
    voice: deps.voice,
    publishRow,
    folder,
    log: k.log,
    clock: k.clock,
    busy: (id, on) => {
      const before = busy.size > 0;
      if (on) busy.add(id);
      else busy.delete(id);
      if (before !== busy.size > 0) env.host?.setBusy(busy.size > 0);
    },
  });
  deps.voice.addModelHold(() => (store.unfinished().length > 0 || busy.size > 0 ? "会議の録音中か、話者の分析の途中なので消せません" : null));
  registerDiarizerStorage(deps.storage, { modelsDir, cacheDir: env.diarizerCache ?? path.join(os.homedir(), "Library", "Caches", "kickoff-diarizer"), busy: deps.voice.modelsBusy });
  // 録音中・止めたあとの続きの間の守り（AI に書かせない・人の移動とゴミ箱・プロジェクトの削除・ノートのフォルダの変更を断る）
  const holds = createRecordingHolds({ store, resolve, notes: deps.notes, projects: deps.projects, settings: deps.settings });
  const refreshHeld = holds.refresh;
  const startHolds: ((projectId: number) => string | null)[] = [];
  const session = createRecordingSession({
    k,
    refreshHeld,
    startHeld: (projectId) => firstAnswer(startHolds, (hold) => hold(projectId)),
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
    publishRow,
    keepSegments: async (row) => {
      // 区切りをノートの隣の「<ノートの名前>-区切り」へ（音声を失わないため。録音のフォルダから外すので、開発版の写しや片付けで消えない）
      const place = resolve(row.place);
      const stem = row.note_path.replace(/\.md$/i, "");
      await deps.notes.areaFiles.place(place.project, place.area, `${stem}-区切り`, path.join(folder, row.recorder_id!));
    },
  });

  // Kickoff の中でノートを動かす・ゴミ箱に入れるときは組の音声も一緒にし、表と本文のリンクを付け替える
  deps.notes.addCompanions(
    noteCompanionSource({ store, notes: deps.notes, changed: publishRow, warn: (m, e) => k.log.warn(m, e) }),
  );
  deps.notes.addSaveMerge((e) => writer.merge(e));
  deps.notes.addFixedFolder({ ...RECORDING_FIXED_FOLDER, expected: (project, area) => expectedRecordings({ store, notes: deps.notes }, project, area) });
  deps.notes.addRelocator(async (_project, path) => ({ reason: "名前の変わった録音のフォルダ", paths: relocatedRecordingPaths(path) }));
  // 止めたあとの続きが済むまで、ノートのチャットの指示を待たせる（待つかは毎回いまの録音から決め、写しを持たない。AI に見せないノートにはチャットがない）
  deps.chat.provideNoteGate({
    waitOf: ({ project_id, note_path }) => {
      const place = placeOfQuery({ project_id, area: "notes" });
      return place && noteWaitText(store.unfinishedOfNote(place, note_path));
    },
  });
  const recheckChat = ({ place, note_path }: Pick<RecordingRow, "place" | "note_path">) => {
    const projectId = place.kind === "hidden" ? null : projectIdOfPlace(place, deps.notes.commonProject);
    if (projectId !== null) deps.chat.runner.recheckNote(projectId, note_path);
  };
  k.bus.subscribe((e) => {
    if (e.type !== "meeting_recording") return;
    // 守りを外し終えてから送る（始めた AI の書き込みが、済んだはずの録音の守りで断られないように）
    void refreshHeld()
      .catch((err: unknown) => k.log.warn("会議の録音の守りを引き直せませんでした", err))
      .then(() => recheckChat(e.recording));
  });

  const listApps = env.listApps ?? helperApps(env.recorderHelper ?? null);
  const reportPlaces = connectKeyAndMenu({ k, host: env.host, record: support.record, projects: deps.projects, notes: deps.notes, resolve, start: session.start });

  return {
    name: "meetingRecording",
    api: { recording: session.recording, addStartHold: (hold) => void startHolds.push(hold) },
    routes: [
      meetingRecordingRoutes({
        session,
        get: (id) => store.get(id),
        apps: async () => ({ apps: support.record && env.host ? await listApps() : [] }),
        ofNote: (q) => {
          const place = placeOfQuery(q);
          // 新しい順で返るので、先頭がいまの録音、残りを古い順に
          const [row, ...older] = place ? store.ofNote(place, q.path) : [];
          return { recording: row ? summarize(row) : null, earlier: older.reverse().map(summarize) };
        },
        ofAudio: (q) => {
          const place = placeOfQuery(q);
          const rows = place ? store.inPlace(place) : [];
          const row = rows.find((r) => r.audio_files.some((f) => audioPathFor(r.note_path, f.name) === q.path));
          return { note_path: row?.note_path ?? null };
        },
        setNames: (row, names) => renameSpeakers({ store, writer, publishRow }, row, names),
        rediarize: (row, counts) => {
          // 分け直せるのは音声を置き終えた録音だけ（扱えなかった録音は音声がノートの隣にない）
          if (row.state !== "done" && row.state !== "no_speakers") throw new Conflict("録音中か、話者の分析の途中です");
          void afterStop.diarize(row, counts, { again: true });
          return summarize(store.get(row.id) ?? row);
        },
        retranscribe: (row) => {
          if (row.state !== "done" && row.state !== "no_speakers") throw new Conflict("録音中か、話者の分析の途中です");
          // 音声をノートの隣に置けなかった録音は、切り出す元がない
          if (row.audio_files[0]?.duration_ms == null) throw new Conflict("この録音の音声が残っていないので、起こし直せません");
          if (untranscribedOf(store.ops.metas(row.id)).length === 0) throw new Conflict("起こし直す所がありません");
          void afterStop.retranscribe(row).catch((e: unknown) => k.log.warn(`会議の録音 ${row.id} を起こし直せませんでした`, e));
          return summarize(store.get(row.id) ?? row);
        },
        seen: (row) => store.seeNote(row.place, row.note_path).forEach(publishRow),
        openPrivacy: (pane) => {
          if (!env.host) throw new Conflict("この起動では会議の録音を使えません");
          env.host.openPrivacy(pane);
        },
        summarize,
        settled: (body) => {
          const place = placeOfQuery(body);
          if (place) writer.settle(place, body.path, body.fingerprint);
        },
        opsAfter: (q) => {
          const place = placeOfQuery(q);
          return place ? writer.after(place, q.path, q.fingerprint) : { ops: null, to: null };
        },
      }),
    ],
    afterRestore: async () => (await session.stopAfterRestore()).map((dir) => ({ text: "控えを取ったあとに録った会議の録音が残っています。", path: dir })),
    start: () => {
      reportPlaces();
      void session.resume().then(refreshHeld, (e: unknown) => k.log.warn("会議の録音の続きを流せませんでした", e));
    },
    stop: () => session.close(),
  };
}
