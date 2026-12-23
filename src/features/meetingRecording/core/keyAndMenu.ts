// ほかのアプリの上でも効くキーと、メニューバーの「会議の録音を始める」: 前回の音で、聞かずに録り始める（キーは前回の置き場所。AI に見せない欄は除く）。
// メニューバーに並べる置き場所は、プロジェクトと前回の置き場所が変わったときだけ送る（メインは名前を持たないので、呼び名もここで付ける）
import { errorMessage } from "@shared/foundation/errors";
import { menuPlaces } from "@shared/meetingRecording/places";
import { FIRST_RECORDING_SOURCE, type MeetingRecordingPlace, type MeetingRecordingStartRequest } from "@shared/meetingRecording/types";
import type { Kernel } from "@/foundation/core/kernel";
import type { NotesApi } from "@/features/notes/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { MeetingRecordingHost } from "./host";
import { keyStartPlace, type ResolvedPlace } from "./notePlace";

export interface KeyAndMenuDeps {
  k: Kernel;
  host: MeetingRecordingHost | null;
  /** この Mac で録れるか（録れなければメニューバーに置き場所を送らない） */
  record: boolean;
  projects: Pick<ProjectsApi, "store" | "groups">;
  notes: Pick<NotesApi, "commonProject">;
  resolve(place: MeetingRecordingPlace): ResolvedPlace;
  start(req: MeetingRecordingStartRequest): Promise<unknown>;
}

/** キーとメニューバーから始める受け手を登録し、置き場所を送る関数を返す（起動のときにも送る） */
export function connectKeyAndMenu(d: KeyAndMenuDeps): () => void {
  const { k, host } = d;
  const fail = (why: string) => host?.notify("会議の録音を始められませんでした", why);
  const startAt = (place: MeetingRecordingPlace) => {
    d.start({ place, source: k.settings.get().meeting_recording_last_source ?? FIRST_RECORDING_SOURCE }).catch((e: unknown) => fail(errorMessage(e)));
  };
  host?.onKeyPressed(() => {
    const got = keyStartPlace(k.settings.get().meeting_recording_last_place, d.resolve);
    if ("reason" in got) return host?.askPlace("会議の録音を始められませんでした", got.reason);
    startAt(got.place);
  });
  host?.onStartAt(startAt);

  let lastPlaces = "";
  const reportPlaces = () => {
    if (!host || !d.record) return;
    const places = menuPlaces({ projects: d.projects.store.list(), groups: d.projects.groups.layout(), common: d.notes.commonProject() !== null, last: k.settings.get().meeting_recording_last_place });
    const text = JSON.stringify(places);
    if (text === lastPlaces) return;
    lastPlaces = text;
    host.setPlaces(places);
  };
  k.bus.subscribe((e) => {
    if (e.type === "project" || e.type === "project_deleted" || e.type === "project_groups" || e.type === "settings") reportPlaces();
  });
  return reportPlaces;
}
