// 片付け中の印の形。付けるのは run（workplaceHolds.ts）、受け取って渡すだけなのは tools（aiChatRemove.ts）。兄弟のフォルダどうしを循環させないように、どちらの外にも置く

/** 片付け中の印（外せるのは、付けて受け取った人だけ） */
export interface WorkplaceHold {
  /** 外す（2 回目からは何もしない）。成功しても失敗しても必ず呼ぶ */
  release(): void;
}
