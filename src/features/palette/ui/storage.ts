// palette の画面の保存（キーは kickoff:palette:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { arrayOf, defineSettings, flag, list, record, single } from "@/foundation/ui/storage";
import { parsePicks, parseRecents } from "./recentModel";

export const storage = defineSettings("palette", {
  /** ⌘K のピルごとの ON / OFF（探す対象の ID → ON か。覚えていないピルは持ち主の初めの値。./pillModel.ts） */
  pills: record((v): v is boolean => typeof v === "boolean"),
  /** 前の保存: ⌘K で ON にしていた探す対象だけ（pills を覚える前の形。pills が覚えていない、そのころからあるピルを読むときだけ使う） */
  targets: list(),
  /** ⌘K の最近開いたもの（新しい順。何をいつ開いたかと使い方の重みだけ。./recentModel.ts） */
  recents: single(arrayOf(parseRecents), { ids: true }),
  /** ⌘K で打った言葉と選んだ行の組（使い方の点数） */
  picks: single(arrayOf(parsePicks), { ids: true }),
  /** ⌘⇧A（作業中・待ちのチャットの一覧）に、アーカイブ済みのプロジェクトのチャットも出すか */
  activeShowArchivedProjects: flag(),
  /** ⌘⇧A の一覧で隠す状態（下書き・作業中・回答待ち・未読・失敗のうち、入力欄の下の行で外したもの。隠したものだけを覚える。palette/PaletteStateFilter） */
  activeHiddenStates: list(),
});
