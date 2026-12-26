// コアのサーバーと GitHub CLI の状態
import type { HostApiVersion } from "@shared/foundation/api/version";

/** Kickoff サーバー（コア）の状態（画面の左下の接続の詳細）。API の版も添える（@shared/api/version） */
export interface ServerStatus extends HostApiVersion {
  version: string;
  started_at: string;
  /** 待ち受けているアドレス（127.0.0.1 ならこの Mac からだけ） */
  host: string;
  port: number;
  /** スマホ連携がオンか（設定の mobile_enabled。スマホからつなげるか） */
  mobile_enabled: boolean;
  /** 作業中のチャットの数 */
  agents: { running: number };
  /** 会議の録音中か（npm run install-app が入れ替えを断る。会議の録音を組み立てていなければ false） */
  meeting_recording: boolean;
  /** 利用者が終えるときに、済むまで待つ仕事の残りの数（ストレージのまとめての削除。npm run install-app が入れ替えを断る） */
  work_before_quit: number;
  /** DB を作ったときに決めた ID（画面が覚えている ID 入りの表示の状態を、DB を作り直したら捨てる目印）。スマホ連携の本体の ID も兼ねる */
  database_id: string;
}

/** SSE（/api/events）の最初の行 hello（名前付きの知らせ。BusEvent とは別）: 本体の版・API の版・本体の ID */
export interface ServerHello extends HostApiVersion {
  core_version: string;
  host_id: string;
}

export interface GitHubStatus {
  installed: boolean;
  logged_in: boolean;
  account?: string;
  detail: string;
}
