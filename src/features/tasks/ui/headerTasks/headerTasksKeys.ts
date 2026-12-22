// 見出しのタスクの一覧を開く・閉じるコマンド（⌘K。既定のキーはない）。開閉は見出しのボタン（HeaderTasksButton）が持つので、登録先を通して頼む
import { ClipboardList } from "lucide-react";
import { commandHandler, commands } from "@/foundation/ui/commands";

/** 開く・閉じる（見出しのボタンが受ける） */
export const headerTasksToggles = commandHandler();
/** 見出しのボタンがいま見えているか（見出しのボタンが答える。ボタンがなければ false） */
export const headerTasksShown = commandHandler();

export const headerTasksCommand = commands.item({
  id: "tasks.toggleHeaderTasks",
  title: "見出しのタスクの一覧を開く・閉じる",
  group: "操作",
  icon: ClipboardList,
  keywords: "みだしのたすくのいちらんをひらくとじる midashinotasukunoichiranwohirakutojiru たすく tasuku いちらん ichiran task list popover",
  // ボタンが見えていなければ一覧を出す所がない（共通のプロジェクト・狭い幅でパネルが真ん中を隠している間）
  when: () => headerTasksShown.run(),
  run: () => headerTasksToggles.run(),
});
