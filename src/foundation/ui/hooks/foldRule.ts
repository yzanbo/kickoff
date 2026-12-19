// まとまりの開閉の決まり（React を読まない。まとまりの出し方を決める純粋な関数が持ち、useFold・useFolds と描く部品が同じ決め方で開閉を決める）

/** 開閉の決まり: always = いつも開く（見出しのない一覧など）/ fold = 覚えた開閉（場所の中のキー key。覚えていなければ defaultOpen） */
export type FoldRule = { readonly kind: "always" } | { readonly kind: "fold"; readonly key: string; readonly defaultOpen: boolean };

/** 覚えた開閉の決まり（キーで覚える） */
export type RememberedFold = Extract<FoldRule, { kind: "fold" }>;

export const ALWAYS_OPEN: FoldRule = { kind: "always" };

export const foldRule = (key: string, defaultOpen: boolean): RememberedFold => ({ kind: "fold", key, defaultOpen });

/**
 * 開いているか（saved: 覚えた値。覚えていなければ null。forceOpen: 覚えた値によらず開いて見せる（検索・絞り込みの間））。
 * forceOpen で開いて見せている間も覚えた値は変えない（絞り込みをやめると覚えた開閉に戻る）
 */
export const isFoldOpen = (rule: FoldRule, saved: boolean | null, forceOpen = false): boolean => rule.kind === "always" || forceOpen || (saved ?? rule.defaultOpen);
