// attachments が window.kickoff を読む所（Mac のアプリの中だけ分かる、添付するファイルの元の場所）

/** 選んだ・落とした・貼ったファイルの元の絶対パス（Mac のアプリの外・ディスクのファイルでなければ null） */
export const filePathOf = (file: File): string | null => window.kickoff?.filePathOf(file) || null;
