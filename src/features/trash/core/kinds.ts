// ゴミ箱の種類ごとの扱い（上の機能が createX の中で trash の registerKind に渡す。trash は種類の中身を知らない）
import type { SessionKeptReason, TrashKind } from "@shared/trash/types";
import type { StoredTrashItem } from "./db/trash";

/** 本当に消した結果（purged = 消した / released = 使われていたので、消さずに行だけ外す / kept = 消せなかったので、理由を付けて行を残す） */
export type PurgeOutcome = { kind: "purged" } | { kind: "released" } | { kind: "kept"; reason: SessionKeptReason };

export interface PurgeContext {
  /** 裏の片付けから呼ばれた（時間と失敗の数に上限を付ける）。利用者が「完全に消す」を押して待っているときは false */
  limited: boolean;
  /** アプリの終了。止まったら投げてやめ、次に呼ばれたときに続きから消す */
  signal: AbortSignal;
}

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
   * 戻す手順の全体（ファイルを元の場所へ動かすところから restore まで）を包む。戻してはいけないときは、run を呼ぶ前に投げる（何も動かないうちに断れるように）
   */
  whileRestoring?<T>(item: StoredTrashItem, run: () => Promise<T>): Promise<T>;
  /**
   * 置き場の中身を restore の中で自分で元へ戻す（ワークツリー: 戻す前に元の場所・git の管理フォルダ・ブランチを確かめ、ブランチを作り直してから移す）。
   * サービスは中身を動かさず、restore が済んだら空になった入れ物を消す（中身の場所は storedOf）
   */
  ownsFiles?: boolean;
  /**
   * 本当に消す（何も返さなければ、消したことにする）。長くかかる種類は少しずつ消し、中身を消し始める直前に店の startPurge で印を付ける。
   * 印の付いた行は一覧から外れて戻せなくなるので、残す（kept）ことのある種類は付けない
   */
  purge?(item: StoredTrashItem, ctx: PurgeContext): void | PurgeOutcome | Promise<void | PurgeOutcome>;
  /**
   * この種類のものをまとめて消すときの順番・試し直し・打ち切りを決める（省けば、並びのまま 1 回ずつ消す）。
   * purge は 1 件を消して結果を返す（失敗しても投げず null。失敗は呼んだ側が覚える）。呼ばなかったものは、何もせず次の片付けに回る
   */
  purgeEach?(items: StoredTrashItem[], purge: (item: StoredTrashItem) => Promise<PurgeOutcome | null>, ctx: PurgeContext): Promise<void>;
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
