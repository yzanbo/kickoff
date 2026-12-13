// chatPanel のコマンド: ⌘N・⌘T 新しいチャット（⌘K にも出す）
import { SquarePen } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { openAppDialog } from "@/foundation/ui/shell/points";
import { newChatInWindow } from "./popout/newChatInWindow";

/**
 * ⌘T はブラウザの「新しいタブ」と同じ手の動き。./appHosts.ts が、開いている（なければサイドバーで選んでいる）プロジェクトで始める（プロジェクトがなければ案内）。
 * 別ウィンドウでは、チャットの別ウィンドウならそのウィンドウの新しいタブ、ほかは本体のウィンドウを前に出して本体で
 */
export const newChatCommand = commands.item({
  id: "chat.new",
  title: "新しいチャット",
  group: "操作",
  icon: SquarePen,
  keywords: "あたらしいちゃっと atarashiichatto あたらしい atarashii ちゃっと chatto しんき shinki 新規 つくる tsukuru new chat",
  keys: ["mod+n", "mod+t"],
  windows: "both",
  fromPopout: "main",
  run: (ctx) => (ctx.window === "popout" ? newChatInWindow.run() : openAppDialog("newChat")),
});
