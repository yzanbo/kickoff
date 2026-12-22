// 最大表示しているパネル（ツールパネル・下のパネル）を解く頼み。受けるのは両方の状態を持つ App（パネルの持ち主どうしは互いを読まない）
import { commandHandler } from "@/foundation/ui/commands";

/** いまのウィンドウの真ん中を見せるために、最大表示しているパネルを解く（閉じたパネルに残っている最大表示も。何度呼んでも同じ結果） */
export const unmaximizePanels = commandHandler();
