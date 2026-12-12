// palette がアプリの根に置く物: ⌘K のコマンドパレット（別ウィンドウでは、そのウィンドウの上に開く）
import type { AppHost } from "@/foundation/ui/shell/points";
import { CommandPalette } from "./CommandPalette";

export const commandPaletteHost: AppHost = { id: "commandPalette", windows: "both", order: 240, dialog: { id: "commandPalette", Dialog: CommandPalette } };
