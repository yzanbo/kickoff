// ボードとチャットの切り替え（キーの登録の一覧の項目。既定のキーはなく、⌘K には出さない）。見出しの切り替え（ProjectViewSwitch）が受ける
import { commandHandler, commands } from "@/foundation/ui/commands";

/** 見出しの切り替えが、プロジェクトの画面を出している間だけ置く（メインのウィンドウだけ） */
export const viewSwitches = commandHandler();

export const switchViewCommand = commands.item({ id: "projects.switchBoardChats", title: "ボードとチャットの切り替え", run: () => viewSwitches.run() });
