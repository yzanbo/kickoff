// 録音中と止めたあとの続き（音声をまとめる・話者を付ける・起こし直す）の間の守り: ノートと音声を AI に書かせず、人の移動・ゴミ箱も断り（notes の addWriteHold）、
// そのプロジェクトの削除・ノートのフォルダの変更（projects の addFolderLock）と、ノートの親フォルダ・共通のノートのフォルダの設定の変更（settings の onUpdate）を断る。
// 済んでいない録音（store.unfinished）があるかで決める（遅れた文字を書き込んでいる間・起こし直している間も、状態は済んでいない）
import path from "node:path";
import type { SettingsPatch } from "@shared/foundation/contract/settings";
import { isInside } from "@/foundation/core/system/paths";
import { Conflict } from "@/foundation/core/errors";
import type { NotesApi } from "@/features/notes/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { SettingsApi } from "@/features/settings/core/index";
import { audioPathFor } from "@shared/meetingRecording/transcript";
import type { ResolvedPlace } from "./notePlace";
import type { RecordingRow, RecordingStore } from "./store";

/** AI に書かせない間・人が動かせない間の断りの文（読むのはかまわない） */
const HELD_REASON = "このノートは会議の録音中か、話者を付けている・文字を起こしている途中なので、いまは書き換え・移動・削除ができません（読むのはかまいません）。済んでからにしてください";
/** プロジェクトの削除・ノートのフォルダの変更を断る理由（projects が「…ので、〇〇できません」と続ける） */
const FOLDER_LOCK_REASON = "会議の録音中か、話者を付けている・文字を起こしている途中のノートがある";
/** ノートのフォルダの場所を変える設定（変えると、録音のノートの置き場所が変わる） */
const FOLDER_SETTINGS = ["notes_dir", "common_notes_dir"] as const satisfies readonly (keyof SettingsPatch)[];

interface HoldDeps {
  store: RecordingStore;
  resolve(place: RecordingRow["place"]): ResolvedPlace;
  notes: Pick<NotesApi, "areaFiles" | "addWriteHold" | "commonProject">;
  projects: Pick<ProjectsApi, "addFolderLock">;
  settings: Pick<SettingsApi, "onUpdate">;
}

export function createRecordingHolds(d: HoldDeps): { refresh(): Promise<void> } {
  // 書かせないノートと音声の絶対パス（録音の様子が変わるたびに引き直す）
  let held: string[] = [];
  /** 引き直しの回数（重なった引き直しのうち、最後に始めたものだけを使う: 古い様子で上書きしないため） */
  let round = 0;
  // 守るパスそのものか、それを含むフォルダへの書き込み・移動を断る（isInside は同じパスにも当たる）
  d.notes.addWriteHold((target) => (held.some((p) => isInside(target, p)) ? HELD_REASON : null));
  // プロジェクトの ID（共通のノートは共通のプロジェクト。プロジェクトの店の ID で比べる）
  const projectIdOf = (row: RecordingRow) => (row.place.kind === "common" ? (d.notes.commonProject()?.id ?? null) : row.place.project_id);
  d.projects.addFolderLock((projectId) => (d.store.unfinished().some((row) => projectIdOf(row) === projectId) ? FOLDER_LOCK_REASON : null));
  d.settings.onUpdate({
    before(patch, current) {
      const moves = FOLDER_SETTINGS.some((key) => patch[key] !== undefined && patch[key] !== current[key]);
      if (moves && d.store.unfinished().length > 0) throw new Conflict(`${FOLDER_LOCK_REASON}ので、ノートのフォルダを変えられません。済んでから行ってください`);
    },
  });
  return {
    async refresh() {
      const mine = ++round;
      const paths: string[] = [];
      for (const row of d.store.unfinished()) {
        try {
          const place = d.resolve(row.place);
          const dir = await d.notes.areaFiles.dir(place.project, place.area);
          paths.push(path.join(dir, row.note_path), ...row.audio_files.map((f) => path.join(dir, audioPathFor(row.note_path, f.name))));
        } catch {
          // 置き場所がなくなった（プロジェクトを消した）録音は守れない
        }
      }
      if (mine === round) held = paths;
    },
  };
}
