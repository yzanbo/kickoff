// チャットに覚えた「AI が知らせたコンテキストの上限」のうち、当てにならなくなったものを空にする束（どこで消しても同じ列を消すように 1 か所に置く）

/** 自動圧縮の実測だけを空にする（上限の設定・プロジェクトの設定が変わった。会話とモデルは同じなので、コンテキストの上限は残す） */
export const NO_COMPACT_MEASURE = { context_auto_compact_window: null, context_auto_compact_threshold: null, context_auto_compact_enabled: null } as const;

/** コンテキストの上限と自動圧縮の実測を空にする（モデル・AI・会話が替わった） */
export const NO_CONTEXT_LIMITS = { context_window: null, ...NO_COMPACT_MEASURE } as const;
