// palette が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌘K と、チャットの中の文言の全文検索のコマンド・⌘K の「操作」のピル・最近開いたものを消すコマンド・⌘K の中だけで効くキー
import { commands, keyItems } from "@/foundation/ui/commands";
import { appHosts, openAppDialog } from "@/foundation/ui/shell/points";
import { commandPaletteHost } from "./appHosts";
import { commandPaletteSource } from "./commandSources";
import { clearRecentsCommand, contentSearchCommand } from "./commands";
import { paletteKeys } from "./keys";
import { paletteSources } from "./sources";

export const contributes = [
  // 別ウィンドウで押したら、本体のウィンドウを前に出して開く
  commands.item({ id: "palette.open", title: "検索・移動", keys: "mod+k", fromPopout: "main", run: () => openAppDialog("commandPalette") }),
  contentSearchCommand,
  clearRecentsCommand,
  ...keyItems(paletteKeys),
  appHosts.item(commandPaletteHost),
  paletteSources.item(commandPaletteSource),
];
