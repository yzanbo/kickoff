// もうすぐ消えるチャットの型（日数と名前は @shared/chat/expiry）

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

/** ゴミ箱に入れた結果（trash_id = ゴミ箱の行の ID。画面の「元に戻す」が使う / kept = 動いた・固定したなどで対象でなくなっていたか、入れられなかった組） */
export interface ChatExpiryTrashResult {
  trashed: { chat_id: number; trash_id: string }[];
  kept: number[];
}
