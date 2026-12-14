// ⌘K の会議の録音の操作（行の並びは ./paletteModel.ts）: 録っていなければ置き場所ごとの「会議の録音を始める」、録音中は「会議の録音を止める」だけ。
// 音は前回と同じ（メニューバーと同じ）。ショートカットの一覧でキーを付けたときは、ほかのアプリの上でも効くキーと同じく、前回の置き場所に録り始める・止める
import { Disc, Square } from "lucide-react";
import { hotkeyLabel, meetingRecordingHotkeyOf } from "@shared/meetingRecording/hotkey";
import { placeLabel } from "@shared/meetingRecording/places";
import { FIRST_RECORDING_SOURCE, type MeetingRecordingPlace } from "@shared/meetingRecording/types";
import type { NoteArea } from "@shared/notes/areas";
import { formatClock } from "@shared/meetingRecording/transcript";
import { isActiveUserProject } from "@shared/projects/kinds";
import { commands } from "@/foundation/ui/commands";
import { settingsStore } from "@/foundation/ui/settings/appSettings";
import { currentNoteAreas } from "@/features/notes/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import { elapsedOf } from "../notes/bannerModel";
import { startRecording, stopRecording } from "../recordingActions";
import { meetingRecordingStatusStore } from "../store";
import { startRows } from "./paletteModel";

const GROUP = "会議の録音";
/** 探す言葉（短い呼び方・英語。名前全体の読みは行ごとに足す） */
const KEYWORDS = "かいぎのろくおん kaiginorokuon ろくおん rokuon kaigi meeting record recording";

/** いまのキーの表示（設定の値。既定は開発版と製品版で別） */
const hotkeyText = () => hotkeyLabel(meetingRecordingHotkeyOf(settingsStore.get().data?.meeting_recording_hotkey ?? null, import.meta.env.DEV));

/** 録り始める所のノートのプロジェクトと置き場（共通のノートは共通のプロジェクト。使えなければ null） */
function noteOfPlace(place: MeetingRecordingPlace, commonProjectId: number | null): { projectId: number; area: NoteArea } | null {
  if (place.kind === "common") return commonProjectId === null ? null : { projectId: commonProjectId, area: "notes" };
  return { projectId: place.project_id, area: place.kind === "hidden" ? "ai_hidden" : "notes" };
}

/** 前回の置き場所に前回の音で録り始める（キーから。録音中・前回がない・使えないときは走らせない） */
function startAtLastPlace(): boolean {
  // まだ届いていなければ読み始める（届くまでは走らせない。次に押したときから効く）
  meetingRecordingStatusStore.ensure();
  const status = meetingRecordingStatusStore.get().data;
  const settings = settingsStore.get().data;
  const last = settings?.meeting_recording_last_place ?? null;
  if (!status?.available || status.current || !last) return false;
  const note = noteOfPlace(last, currentNoteAreas().commonProjectId);
  if (!note) return false;
  void startRecording(last, settings?.meeting_recording_last_source ?? FIRST_RECORDING_SOURCE, note);
  return true;
}

export const startRecordingCommand = commands.item({
  id: "meetingRecording.start",
  title: "会議の録音を始める",
  group: GROUP,
  keywords: `かいぎのろくおんをはじめる kaiginorokuonwohajimeru ${KEYWORDS} start`,
  icon: Disc,
  windows: "both",
  run: () => startAtLastPlace(),
  paletteTargets(ctx) {
    const status = meetingRecordingStatusStore.get().data;
    meetingRecordingStatusStore.ensure();
    // 使えない起動・録音中は出さない（録音は同時に 1 つ。話者を付けている間は始めてよい）
    if (!status?.available || status.current) return [];
    const settings = settingsStore.get().data;
    const projects = currentProjectsIndex().projects.filter(isActiveUserProject);
    const areas = currentNoteAreas();
    const rows = startRows({
      projects,
      common: areas.commonProjectId !== null,
      hidden: areas.hiddenReady,
      last: settings?.meeting_recording_last_place ?? null,
      viewing: ctx.projectId,
      hotkey: hotkeyText(),
    });
    const source = settings?.meeting_recording_last_source ?? FIRST_RECORDING_SOURCE;
    return rows.map((row) => ({
      key: row.key,
      name: row.projectName ?? row.detail,
      detail: row.detail,
      keys: row.keys,
      run: () => {
        const note = noteOfPlace(row.place, areas.commonProjectId);
        if (note) void startRecording(row.place, source, note);
      },
    }));
  },
});

export const stopRecordingCommand = commands.item({
  id: "meetingRecording.stop",
  title: "会議の録音を止める",
  group: GROUP,
  keywords: `かいぎのろくおんをとめる kaiginorokuonwotomeru ${KEYWORDS} stop`,
  icon: Square,
  windows: "both",
  run: () => {
    if (!meetingRecordingStatusStore.get().data?.current) return false;
    stopRecording();
  },
  paletteTargets() {
    const current = meetingRecordingStatusStore.get().data?.current;
    if (!current) return [];
    const project = current.place.kind === "common" ? null : currentProjectsIndex().projectName(current.place.project_id);
    const where = placeLabel(current.place, project ?? "");
    return [{ key: "current", name: where, detail: `${formatClock(elapsedOf(current, Date.now()))}・${where}`, keys: hotkeyText(), run: stopRecording }];
  },
});
