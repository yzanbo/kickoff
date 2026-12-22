// ゴミ箱の種類ごとの扱い（上の機能が createX の中で trash の registerKind に渡す。trash は種類の中身を知らない）
import type { TrashKind } from "@shared/trash/types";
import type { StoredTrashItem } from "./db/trash";

/**
 * 種類ごとの扱い（チャット・プロジェクトなど、置き場にファイルを置かないもの・戻すときに一緒に戻すものがある種類）。
 * 行を消す・置き場のフォルダを消すのはサービスがする
 */
export interface TrashKindHandler {
  /**
   * 元に戻す（ファイルの種類は、ファイルを戻したあとに呼ぶ。restoredPath は戻した場所 = 同じ名前があって別の名前で戻したなら元の場所と違う）。
   * 文を返せば、戻した知らせに添える（作り直したブランチの名前など）
   */
  restore?(item: StoredTrashItem, restoredPath: string | null): void | string | Promise<void | string>;
  /**
   * 置き場の中身を restore の中で自分で元へ戻す（ワークツリー: 戻す前に元の場所・git の管理フォルダ・ブランチを確かめ、ブランチを作り直してから移す）。
   * サービスは中身を動かさず、restore が済んだら空になった入れ物を消す（中身の場所は storedOf）
   */
  ownsFiles?: boolean;
  /**
   * 本当に消す。長くかかる種類は少しずつ消し、中身を消し始める直前に店の startPurge で印を付ける。signal が止まったら（アプリの終了）投げてやめ、
   * 次に呼ばれたときに続きから消す
   */
  purge?(item: StoredTrashItem, signal: AbortSignal): void | Promise<void>;
}

/** 登録する種類（上の機能が createX の中で registerKind に渡す） */
export interface TrashKindDef extends TrashKindHandler {
  kind: TrashKind;
  /**
   * この種類の中身を置くフォルダ（省けばデータのフォルダの trash/。AI の kickoff-trash が書ける＝ AI が読める置き場なので、AI に読ませないもの
   * （AI に見せないノート）は、AI に渡さない別のフォルダを持つ。AI の kickoff-trash が置いたものの取り込みは trash/ だけを見る）
   */
  dir?: string;
}
