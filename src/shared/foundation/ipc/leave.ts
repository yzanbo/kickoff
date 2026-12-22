// ウィンドウをまたいで書きかけを確かめるときの、メインと画面の受け渡しの形（順番はメインの leave/leaveSession.ts、画面の受け手は document/leaveRequests.ts）。
// 文の中身は渡さない（渡すのは見分け・題名・文の短い見分けだけ）
import type { LeaveAnswer, LeaveItem, LeaveQuestion } from "@shared/foundation/leave";

/** 書きかけ 1 つの指し方（描き直しで登録し直されても引けるよう、登録の番号では指さない） */
export type LeaveAddress = Pick<LeaveItem, "key" | "step" | "stamp">;

/** メインから画面への頼み */
export type LeaveRequest =
  /** 書きかけを並べる（under は文書の見分けの頭。null なら全部） */
  | { kind: "list"; under: string[] | null }
  /** 入力を止め、text を重ねて出す */
  | { kind: "hold"; text: string }
  /** 止めた入力を戻す（聞いている途中なら、聞くのもやめる） */
  | { kind: "release" }
  /** 文書 1 つを保存するか聞く（action は何をするかの 1 文） */
  | { kind: "ask"; question: LeaveQuestion; action: string }
  | { kind: "save"; at: LeaveAddress }
  /** ほかのウィンドウが同じ文を保存した: 保存済みにそろえる */
  | { kind: "settle"; at: LeaveAddress; hash: string }
  | { kind: "discard"; items: LeaveAddress[] }
  /** 書きかけを、待たずに控えに残す */
  | { kind: "flush" }
  /** 作業場所（root）のファイル・フォルダ（paths）の中で、書きかけのあるファイルを 1 つ探す（聞かない・何も変えない） */
  | { kind: "dirtyFile"; root: string; paths: string[] };

/** 済んだ頼みの答え（ok は答えのないもの。failed は画面の中で失敗した） */
export type LeaveResult =
  | { kind: "items"; items: LeaveItem[] }
  | { kind: "answer"; answer: LeaveAnswer | null }
  | { kind: "saved"; ok: boolean; hash: string | null }
  | { kind: "file"; path: string | null }
  | { kind: "ok" }
  | { kind: "failed" };

/** 画面からメインへの返事（working = 受け取って進めている / waiting = 利用者の答えを待っている / done = 済んだ） */
export type LeaveReply = { state: "working" } | { state: "waiting" } | { state: "done"; result: LeaveResult };
