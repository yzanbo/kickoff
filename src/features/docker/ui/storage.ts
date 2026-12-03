// docker の画面の保存（キーは kickoff:docker:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, flag, number, single, text } from "@/foundation/ui/storage";

export const storage = defineSettings("docker", {
  /** ログの画面の行の頭に時刻を出すか */
  logTimestamps: flag(true),
  /** ログの画面の長い行を折り返すか（折り返さなければ横にスクロール） */
  logWrap: flag(true),
  /** ログの画面の高さ（Docker の画面の高さに対する %。一覧との境目のつまみで変える） */
  logHeight: number(55),
  /** 全 Docker の画面で右に開いたログ（allDockerModel の JSON。プロジェクトの ID とコンテナの ID を含む。右サイドバーの Docker のログは覚えない） */
  allSelected: single(text(), { ids: true }),
  /** 全 Docker の画面の左の欄の並びの幅と、隠しているか（compose の行を並べるので広め。右サイドバーの Docker とは別に覚える） */
  allListWidth: number(600),
  allListHidden: flag(false),
});
