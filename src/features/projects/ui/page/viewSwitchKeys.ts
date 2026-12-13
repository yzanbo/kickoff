// ボードとチャットの切り替え（キーの登録の一覧の項目。既定のキーはなく、⌘K にも出す）。見出しの切り替え（ProjectViewSwitch）が受ける
import { ArrowLeftRight } from "lucide-react";
import { commandHandler, commands } from "@/foundation/ui/commands";

/** 見出しの切り替えが、プロジェクトの画面を出している間だけ置く（メインのウィンドウだけ） */
export const viewSwitches = commandHandler();

export const switchViewCommand = commands.item({
  id: "projects.switchBoardChats",
  title: "ボードとチャットの切り替え",
  group: "操作",
  icon: ArrowLeftRight,
  keywords: "ぼーどとちゃっとのきりかえ boodotochattonokirikae ぼーど boodo bodo ちゃっと chatto きりかえ kirikae board chats switch kanban",
  // 見出しの切り替えはプロジェクトの画面（ボード・チャット）にだけある
  when: ({ projectId }) => projectId !== null,
  run: () => viewSwitches.run(),
});
