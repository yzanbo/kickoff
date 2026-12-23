// 終了の片付けの上限（Electron に依らない決まり。shutdown.ts が使う）

/** いつもの片付けの上限（この中にコアの終わりも収める） */
export const SHUTDOWN_MS = 5000;

/**
 * 裏の仕事（消したワークツリーの後片付けなど）がある間の上限。ウィンドウは隠れているので終了が遅く見えず、後片付けを時間がたってから勝手に続ける危なさもないので、
 * 終わるのを待つ。コアは裏の仕事を上限まで待ち、残りでいつもの片付けをする（コアの LINGERING_SETTLE_MS と同じ前提）
 */
export const LINGERING_SHUTDOWN_MS = 30_000;

/** 片付けの上限（lingering はコアに聞いた裏の仕事の数。聞けなければ 0） */
export const shutdownLimitMs = (lingering: number): number => (lingering > 0 ? LINGERING_SHUTDOWN_MS : SHUTDOWN_MS);
