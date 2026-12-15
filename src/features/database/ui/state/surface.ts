// DB クライアントの置き場所（ツールパネル・ツールパネルの DB だけの別ウィンドウ・全 DB の右）。開いているタブ・木の開き具合・書きかけの SQL はここごとに覚える
export type DbSurface = { kind: "side"; projectId: number } | { kind: "window"; projectId: number } | { kind: "all"; projectId: number };

/** 保存のキーの族の名前（side-<プロジェクト> = ツールパネル / window-<プロジェクト> = ツールパネルの DB だけの別ウィンドウ / all-<プロジェクト> = 全 DB。side はキーに入るので前の名前のまま） */
export const dbSurfaceKey = (s: DbSurface): string => `${s.kind}-${s.projectId}`;
