// タスクの画面の置き場所ごとの覚え（開いている 1 件と、見ているタブ）と、1 件を開く入口
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";

/** 置き場所（panel = ツールパネルとその別ウィンドウ・window = 画面だけの別ウィンドウ） */
export type TaskPlace = "panel" | "window";

/** その置き場所の覚え */
export const placeSettingsOf = (place: TaskPlace, projectId: number) =>
  place === "window"
    ? { open: storage.settings.windowOpen(projectId), tab: storage.settings.windowListTab(projectId) }
    : { open: storage.settings.panelOpen(projectId), tab: storage.settings.panelListTab(projectId) };

/** 1 件を見せる。番号だけを書くと、「タスク候補」のタブを見ている間は出ないので、タブも必ず「タスク」にする（1 件を開く入口は全部ここを通す） */
export function showTask(place: TaskPlace, projectId: number, number: number): void {
  const settings = placeSettingsOf(place, projectId);
  writeSetting(settings.open, number);
  writeSetting(settings.tab, "tasks");
}
