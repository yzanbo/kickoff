// 会議の録音のメニューバーの行（notifications の MenubarContribution の形。src/app/desktop が渡す）: 何を出すかは menuModel.ts、
// ここは様子を集めて描き直しを頼み、選ばれた行を index.ts の操作へ渡す。コアが止まっていても出す（録音中かはメインが知るため）
import type { MeetingRecordingMenuPlace } from "@shared/meetingRecording/types";
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { systemClock, type TimerHandle } from "@/foundation/core/clock";
import { RECORDING_MENU_IDS, recordingMenuItems, startKeyOf } from "./menuModel";

/** 録っている間、メニューバーの経過を描き直す間 */
const TICK_MS = 1000;

/** 行に出す様子（経過の時刻と、コアが送る置き場所の一覧はここで足す） */
type RecordingMenuState = Omit<Parameters<typeof recordingMenuItems>[0], "now" | "places">;

export function createRecordingMenubar(deps: {
  state(): RecordingMenuState;
  stop(): void;
  continueRecording(): void;
  openPrivacy(): void;
  /** 置き場所を選んだ（始めるかの判断はコア） */
  startAt(place: MeetingRecordingMenuPlace["place"]): void;
}) {
  /** 「会議の録音を始める」に並べる置き場所（コアが送る。届くまでは空 = 出さない） */
  let places: MeetingRecordingMenuPlace[] = [];
  let tick: TimerHandle | null = null;
  let redraw = () => {};
  /** メニューバーのメニューを開く（補助コマンドを起こすときに notifications が渡す） */
  let openMenu = () => {};

  return {
    contribution: {
      source: "meetingRecording",
      items: (): MenubarHelperMenuItem[] => recordingMenuItems({ ...deps.state(), now: systemClock.now(), places }),
      select(id: string) {
        if (id === RECORDING_MENU_IDS.stop) return deps.stop();
        if (id === RECORDING_MENU_IDS.continue) return deps.continueRecording();
        if (id === RECORDING_MENU_IDS.privacy) return deps.openPrivacy();
        const chosen = places.find((p) => p.key === startKeyOf(id));
        if (chosen) deps.startAt(chosen.place);
      },
      watch(fn: () => void, open: () => void) {
        redraw = fn;
        openMenu = open;
      },
    },
    /** 様子が変わった: 録っている間だけ毎秒描き直し、いま描き直す */
    changed(recording: boolean) {
      if (recording && !tick) tick = systemClock.setInterval(() => redraw(), TICK_MS);
      if (!recording && tick) {
        systemClock.clearInterval(tick);
        tick = null;
      }
      redraw();
    },
    /** 描き直すだけ（録っているかは変わらないとき） */
    redraw: () => redraw(),
    setPlaces(value: MeetingRecordingMenuPlace[]) {
      places = value;
      redraw();
    },
    openMenu: () => openMenu(),
  };
}
