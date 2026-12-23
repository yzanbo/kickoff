// snap-all のサイドバーの組（サイドバーだけを 1 つのテーマで撮る。snap-all.mjs が読む）。
// 見え方の組は、画面のページで sidebar/ui/testing.ts の sidebarViewCombos（保存の宣言の値の一覧から作る）を呼んで受け取り、
// ここでは決まったデータの ID を使うもの（撮る前に置く下書き・開閉を開いた組）だけを書く。
// 開閉は初めは閉じていて、閉じた中身は意味の記録に出ないので、開閉を開いた組で子の行とアーカイブ済みの中を撮る
import { STORAGE_IMPORTS, rendererModule } from "./cdp.mjs";

/** サイドバーの組を撮るテーマ */
export const SIDEBAR_THEME = "dark";
/** 意味の記録を取る根 */
const SIDEBAR_ROOT = ".sidebar";
/** 記録の名前の頭（sidebar~<組の名前>） */
export const SIDEBAR_PREFIX = "sidebar~";

/** 組の一覧（[{ name, state }]）を画面のページで作る式 */
export const SIDEBAR_COMBOS_JS = `(async () => (await import(${JSON.stringify(rendererModule("src/features/sidebar/ui/testing.ts"))})).sidebarViewCombos())()`;

/** 撮る前に置く下書き（作成先は alpha。No Chat Group・グループ「調べもの」・固定。保存の値は composer の newChatDrafts と同じ形。e2e の並びを比べる本も置く） */
export const fixtureDrafts = (f) => [
  { key: "new-fixture-1", projectId: f.projects.alpha, text: "一覧の並びを直したい", title: "下書きのチャット" },
  { key: "new-fixture-2", projectId: f.projects.alpha, group: f.groups.research, text: "調べたいこと", title: "グループの下書き" },
  { key: "new-fixture-3", projectId: f.projects.alpha, text: "", title: "固定した下書き", pinned: true },
];

/** 下書きを置く localStorage（databaseId は下書きを起動の片付けで消させないための DB の印。ID を含む保存は、DB の印が違うと起動したときに捨てる） */
export const draftsStorage = (fixture, databaseId) => ({ "kickoff:shell:database-id": databaseId, "kickoff:composer:new-chat-drafts": JSON.stringify(fixtureDrafts(fixture)) });

/**
 * 開閉を開いた組で開くキー: 子のある行の子の行（子の子も）・アーカイブした子の形①の親が入るまとまりのアーカイブ済み・形③のアーカイブ済みの子。
 * 要対応「プロジェクト内」の要対応の行の下の子の行も同じ children:<ID>
 */
const OPEN_PARENTS = ["parent", "child", "taskParent", "waitParent", "waitChild", "archivedParent", "allArchivedParent", "someArchivedParent"];
export const openFolds = (f) => [...OPEN_PARENTS.map((k) => `children:${f.chats[k]}`), `p${f.projects.alpha}/ungrouped/archived`, `children:${f.chats.someArchivedParent}/archived`];

/** 開閉を開いた組（「標準」のままと、要対応の出し方だけを「プロジェクト内」に替えたもの。組の名前は sidebarViewCombos の名前） */
export const OPEN_COMBOS = ["base", "waitingScope=project"];

/**
 * 撮る画面（snap-all.mjs の takeScreen の形）。combos は SIDEBAR_COMBOS_JS の結果、databaseId は DB の印（draftsStorage）
 */
export function sidebarScreens(combos, fixture, databaseId) {
  const local = draftsStorage(fixture, databaseId);
  const screen = ({ name, state }, folds) => ({
    name: `${SIDEBAR_PREFIX}${name}${folds.length ? "+open" : ""}`,
    title: `サイドバー（${name}${folds.length ? "・開閉を開く" : ""}）`,
    hash: (f) => `#/projects/${f.projects.alpha}`,
    local,
    root: SIDEBAR_ROOT,
    themes: [SIDEBAR_THEME],
    // 初めて開くと当たる「標準」が当たってから（選んだビューを覚えてから）組の見え方を当てる。開閉はそのあとに開く
    pre: `${STORAGE_IMPORTS}
      for (let i = 0; i < 100 && !s.readSetting(k.sidebar.viewSelected); i++) await new Promise((r) => setTimeout(r, 50));
      (await import(${JSON.stringify(rendererModule("src/features/sidebar/ui/viewSettings.ts"))})).applySidebarView(${JSON.stringify(state)});
      ${folds.map((key) => `f.setFold("sidebar", ${JSON.stringify(key)}, true);`).join(" ")}`,
  });
  const byName = new Map(combos.map((c) => [c.name, c]));
  const opened = OPEN_COMBOS.map((name) => {
    const combo = byName.get(name);
    if (!combo) throw new Error(`開閉を開く組がありません: ${name}`);
    return screen(combo, openFolds(fixture));
  });
  return [...combos.map((c) => screen(c, [])), ...opened];
}
