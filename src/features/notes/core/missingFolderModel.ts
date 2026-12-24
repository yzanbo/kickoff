// 消えた守るフォルダ（Finder で消された・名前を変えられた）を知らせるかの決まり。覚えるのは missingFolders.ts

/** 消えたと分かったときの覚え（知らせている間と、× で閉じたあとも持つ） */
export interface MissingMemo {
  /** 消えたと分かったときに見つからなかったもの（置き場のフォルダからの相対） */
  lost: readonly string[];
  /** × で閉じた（フォルダが一度戻って、また消えるまで知らせない） */
  dismissed: boolean;
}

/** いま見えたこと */
export interface MissingSeen {
  /** フォルダがある（新しくできたものでも） */
  exists: boolean;
  /** 中にあるはずのもの（置き場のフォルダからの相対） */
  expected: readonly string[];
  /** 覚えている lost のどれかが、元の場所にある */
  back: boolean;
}

/** 次の覚え（null なら覚えない = 知らせない） */
export function nextMissing(memo: MissingMemo | null, { exists, expected, back }: MissingSeen): MissingMemo | null {
  // あるはずのものがなくなれば（記録を全部消した）、次に作り始めるときに「元のフォルダが見つからない」と聞かない
  if (memo?.dismissed) return exists || expected.length === 0 ? null : memo;
  if (memo) {
    if (back) return null;
    // 新しいフォルダができただけでは消さない（元のフォルダは、まだ戻っていない）
    if (memo.lost.some((path) => expected.includes(path))) return memo;
  }
  return !exists && expected.length > 0 ? { lost: [...expected], dismissed: false } : null;
}
