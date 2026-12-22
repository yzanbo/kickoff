// 古いチャットが消えるまでの日数と、アーカイブ・削除の前に添える文（消す判定は上の chatExpiry。文は chat・board・AI のツールが使うので、下のここに置く）

/** 動いていないチャットをゴミ箱に入れるまでの日数 */
export const CHAT_EXPIRY_DAYS = 30;
/** ゴミ箱に入れる前に、一覧に出しておく日数 */
export const CHAT_EXPIRY_NOTICE_DAYS = 7;
/** その一覧の名前（左のサイドバーの行・画面の見出し） */
export const CHAT_EXPIRY_LABEL = "もうすぐ消えるチャット";

/** アーカイブしたチャットがどうなるか */
export const ARCHIVED_EXPIRY_NOTE = `${CHAT_EXPIRY_DAYS} 日たつと、ゴミ箱に入ります（その前の ${CHAT_EXPIRY_NOTICE_DAYS} 日は「${CHAT_EXPIRY_LABEL}」に出ます）。`;

/** アーカイブの確かめに添える文（pinNote = 固定も外れることの文。あれば、固定を勧める文は出さない） */
export const archiveExpiryNote = (pinNote: string): string => (pinNote ? `${pinNote}${ARCHIVED_EXPIRY_NOTE}` : `${ARCHIVED_EXPIRY_NOTE}ずっと残したいときは、アーカイブせずに固定してください。`);

/** 削除の確かめに添える文（pinNote は同じ） */
export const deleteKeepNote = (pinNote: string): string => pinNote || "ずっと残したいときは、削除せずに固定してください。";
