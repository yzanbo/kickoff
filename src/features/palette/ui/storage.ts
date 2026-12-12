// palette の画面の保存（キーは kickoff:palette:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, flag, list, record } from "@/foundation/ui/storage";

export const storage = defineSettings("palette", {
  /** ⌘K のピルごとの ON / OFF（探す対象の ID → ON か。覚えていないピルは持ち主の初めの値。./pillModel.ts） */
  pills: record((v): v is boolean => typeof v === "boolean"),
  /** 前の保存: ⌘K で ON にしていた探す対象だけ（pills を覚える前の形。pills が覚えていない、そのころからあるピルを読むときだけ使う） */
  targets: list(),
  /** ⌘⇧A（作業中・待ちのチャットの一覧）に、アーカイブ済みのプロジェクトのチャットも出すか */
  activeShowArchivedProjects: flag(),
  /** ⌘⇧A の一覧で隠す状態（下書き・作業中・回答待ち・未読・失敗のうち、入力欄の下の行で外したもの。隠したものだけを覚える。palette/PaletteStateFilter） */
  activeHiddenStates: list(),
});
