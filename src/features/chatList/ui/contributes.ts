// chatList が拡張点に出すもの（app/renderer/registry.ts が入れる）: プロジェクトの画面の見出しの状態ごとのチャット・⌘K のチャット・⌘⇧A・Esc で選ぶのをやめる・設定の「表示」の状態ごとのチャットのまとめ方
import { projectHeaderStats } from "@/features/projects/ui";
import { allStateChatsItem, stateStatsItem } from "./projectHeaderStats";
import { commands } from "@/foundation/ui/commands";
import { isTextField } from "@/foundation/ui/lib/keys";
import { activeChatsCommand } from "./commands";
import { selectionClears } from "./selection/selectionClears";
import { paletteSources } from "@/features/palette/ui";
import { chatPaletteSource } from "./paletteSources";
import { settingsItems } from "@/features/settings/ui";
import { stateChatsGroupingItem } from "./appSettings";

export const contributes = [
  projectHeaderStats.item(stateStatsItem),
  projectHeaderStats.item(allStateChatsItem),
  paletteSources.item(chatPaletteSource),
  settingsItems.item(stateChatsGroupingItem),
  activeChatsCommand,
  // 選んでいるときだけ（文字を打つ欄（入力欄・エディタ・ノートの本文・ターミナル）・ダイアログ・メニューの中の Esc は、そちらに任せる）
  commands.item({
    id: "chatList.clearSelection",
    title: "選ぶのをやめる",
    keys: "Escape",
    windows: "both",
    when: ({ event }) => !isTextField(event?.target) && !(event?.target as HTMLElement | null)?.closest?.("[role=dialog], [role=menu]"),
    run: () => selectionClears.run(),
  }),
];
