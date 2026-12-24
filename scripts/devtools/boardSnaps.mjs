// snap-all のボードの組（ボードだけを 1 つのテーマで撮る。snap-all.mjs が読む）。
// 見え方の組は、画面のページで board/ui/testing.ts の boardSnapCombos・BOARD_SNAP_UNGROUPED（layout.ts の値の一覧から作る）を呼んで受け取り、
// ここでは決まったデータの ID を使うもの（置く下書き・覚えさせる No Chat Group の位置・開く開閉）だけを書く。
// どの組もアーカイブ済みを出す（閉じたまとまり「アーカイブ済み n」も記録に入れる）。開閉を開いた組で、アーカイブ済みの中も撮る
import { STORAGE_IMPORTS, rendererModule } from "./cdp.mjs";
import { draftsStorage } from "./sidebarSnaps.mjs";

/** ボードの組を撮るテーマ */
export const BOARD_THEME = "dark";
/** 意味の記録を取る根（ボードの殻: 操作の行と中身） */
const BOARD_ROOT = ".board";
/** 記録の名前の頭（board~<ボード>~<組の名前>） */
export const BOARD_PREFIX = "board~";

/** 組の一覧（{ project, all, ungrouped }。どれも [{ name, state }]）を画面のページで作る式 */
export const BOARD_COMBOS_JS = `(async () => {
  const t = await import(${JSON.stringify(rendererModule("src/features/board/ui/testing.ts"))});
  return { project: t.boardSnapCombos("project"), all: t.boardSnapCombos("all"), ungrouped: t.BOARD_SNAP_UNGROUPED };
})()`;

/** 2 つのボード（開く画面・見え方の保存の名前・開閉を覚える場所） */
const BOARDS = {
  project: { title: "プロジェクトのボード", hash: (f) => `#/projects/${f.projects.alpha}`, setting: "layoutProject", place: (f) => `board:kanban:${f.projects.alpha}` },
  all: { title: "全プロジェクトのボード", hash: () => "#/", setting: "layoutAll", place: () => "board:kanban:all" },
};

/**
 * 画面の中で、描いているボードのモデルにあるアーカイブ済みの開閉をすべて開く文。見え方を書いたあとの描き直し（アーカイブ済みの読み込みも）が済んでから、
 * そのときのモデルのキーを開く
 */
const openArchived = (place) => `
  const stores = await import(${JSON.stringify(rendererModule("src/features/board/ui/boardStores.ts"))});
  const range = await import(${JSON.stringify(rendererModule("src/features/board/ui/boardRangeModel.ts"))});
  for (let i = 0; i < 100 && (document.querySelector(".board-main .board-loading") || !stores.boardModels.get(${JSON.stringify(place)})); i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const rule of range.boardFoldRules(stores.boardModels.get(${JSON.stringify(place)}))) if (rule.kind === "fold" && rule.key.endsWith("archived")) f.setFold(${JSON.stringify(place)}, rule.key, true);`;

/**
 * 撮る画面（snap-all.mjs の takeScreen の形）。combos は BOARD_COMBOS_JS の結果、databaseId は DB の印（draftsStorage）。
 * 組: 2 つのボードの初めの見え方と、そこから 1 項目ずつ変えた組（全プロジェクトのボードはリスト × 列: グループも）・初めの見え方でアーカイブ済みを開いた組・
 * プロジェクトのボードで No Chat Group の位置を覚えた組（初めの見え方のグループの列と、BOARD_SNAP_UNGROUPED のグループのレーン）
 */
export function boardScreens(combos, fixture, databaseId) {
  const local = draftsStorage(fixture, databaseId);
  const screen = (kind, { name, state }, { ungrouped = false, open = false } = {}) => {
    const board = BOARDS[kind];
    const marks = [ungrouped && "No Chat Group の位置を覚える", open && "アーカイブ済みを開く"].filter(Boolean);
    return {
      name: `${BOARD_PREFIX}${kind}~${name}${ungrouped ? "+ungrouped" : ""}${open ? "+open" : ""}`,
      title: `${board.title}（${[name, ...marks].join("・")}）`,
      hash: board.hash,
      local,
      root: BOARD_ROOT,
      themes: [BOARD_THEME],
      // 見え方（アーカイブ済みも出す）と No Chat Group の位置（1 つ目のグループの後ろ。null は覚えていない）を書き、開閉を開く組はそのあとに開く
      pre: (f) => `${STORAGE_IMPORTS}
        const layout = await import(${JSON.stringify(rendererModule("src/features/board/ui/layout.ts"))});
        s.writeSetting(k.groups.ungroupedAt(${f.projects.alpha}), ${JSON.stringify(ungrouped ? [f.groups.research] : null)});
        s.writeSetting(k.board.${board.setting}, { ...layout.DEFAULT_BOARD_VIEW[${JSON.stringify(kind)}], ...${JSON.stringify(state)}, archive: "all" });
        ${open ? openArchived(board.place(f)) : ""}`,
    };
  };
  const base = (kind) => {
    const combo = combos[kind].find((c) => c.name === "base");
    if (!combo) throw new Error(`初めの見え方の組がありません: ${kind}`);
    return combo;
  };
  return [
    ...combos.project.map((c) => screen("project", c)),
    ...combos.all.map((c) => screen("all", c)),
    screen("project", base("project"), { open: true }),
    screen("all", base("all"), { open: true }),
    screen("project", base("project"), { ungrouped: true }),
    ...combos.ungrouped.map((c) => screen("project", c, { ungrouped: true })),
  ];
}
