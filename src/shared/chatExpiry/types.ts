// もうすぐ消えるチャットの型と日数（コアの判定と画面の文が同じ日数を使う）

/** 動いていないチャットをゴミ箱に入れるまでの日数 */
export const CHAT_EXPIRY_DAYS = 30;
/** ゴミ箱に入れる前に、一覧に出しておく日数 */
export const CHAT_EXPIRY_NOTICE_DAYS = 7;

/** confirm = 一覧に見えているチャットなので、確かめてから消す / auto = 全部アーカイブ済みなので、確認なしで消す */
export type ChatExpiryKind = "confirm" | "auto";

/** 一覧の 1 行（一緒に消えるチャットの組。いちばん上のチャットで代表する） */
export interface ChatExpiryItem {
  /** 組のいちばん上のチャット */
  chat_id: number;
  title: string;
  project_id: number;
  note_path: string | null;
  kind: ChatExpiryKind;
  /** あと何日か。0 は、confirm なら 30 日たって確認を待っている、auto なら次の片付けでゴミ箱に入る */
  days_left: number;
  /** 一緒に消える子孫（いちばん上のチャットは入れない） */
  descendant_ids: number[];
  /** そのうち、日付を別に数えているアーカイブ済みの子孫の数 */
  archived_descendants: number;
  /** 組のどれかが未読か */
  unread: boolean;
  /** 組のどれかに、手当てしていない失敗が残っているか */
  failed: boolean;
}

/** 選んだ組（いちばん上のチャットの ID） */
export interface ChatExpiryBody {
  chat_ids: number[];
}

/** ゴミ箱に入れた結果（kept = 動いた・固定したなどで対象でなくなっていたか、入れられなかった組） */
export interface ChatExpiryTrashResult {
  trashed: number[];
  kept: number[];
}
