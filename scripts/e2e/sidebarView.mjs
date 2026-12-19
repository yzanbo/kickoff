// サイドバーの通しの確かめ（sidebar-twice-*・sidebar-*-focus・sidebar-next-chat など）が共通に使う準備: 決まったデータのプロジェクト alpha を開き、
// 初めて開くと当たるビュー「標準」が当たってから見え方の項目を重ねて当て、開閉を開く。
// 行は範囲の選択・キーの操作と同じ「画面の並び」で読む（横スライドの裏（inert）と、閉じたまとまりの中を除く）
import { STORAGE_IMPORTS, rendererModule } from "../devtools/cdp.mjs";
import { until } from "./longList.mjs";

/** 画面の中で使う補助の文（rows: 画面の並びの行・rowsOf: そのチャットの行・click / key: 修飾キー付きで送る・frame: 1 フレーム待つ・selected: 選んだチャット） */
export const SIDEBAR_HELPERS = `
  const rows = () => [...document.querySelectorAll(".workspaces a.chat-row[data-chat-id]")].filter((el) => !el.closest("[inert]") && !el.closest(".collapse:not(.open)"));
  const rowsOf = (id) => rows().filter((el) => el.dataset.chatId === String(id));
  const click = (el, mods = {}) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...mods }));
  const key = (el, k, mods = {}) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...mods }));
  const frame = () => new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 50); });
  const selected = () => [...new Set([...document.querySelectorAll(".workspaces a.chat-row.multi-selected[data-chat-id]")].map((el) => Number(el.dataset.chatId)))].sort((a, b) => a - b);
  const focusedId = () => (document.activeElement?.matches("a.chat-row[data-chat-id]") ? Number(document.activeElement.dataset.chatId) : null);
`;

/** 画面の中で、条件が真になるまで待つ文（longList.mjs の until。5 秒で投げる） */
export { until };

/** alpha（hash を渡せばその画面）を開き、ビュー「標準」に view（見え方の項目の一部）を重ねて当て、folds（開閉のキー）を開いて、行が出るまで待つ */
export async function openSidebar(ctx, view = {}, folds = [], hash = `#/projects/${ctx.fixture.projects.alpha}`) {
  await ctx.open(hash);
  await ctx.eval(`(async () => {
    ${STORAGE_IMPORTS}
    ${until("s.readSetting(k.sidebar.viewSelected)", "サイドバーのビューが当たる")}
    (await import(${JSON.stringify(rendererModule("src/features/sidebar/ui/viewFields.ts"))})).applySidebarView(${JSON.stringify(view)});
    ${folds.map((k) => `f.setFold("sidebar", ${JSON.stringify(k)}, true);`).join(" ")}
    return 1;
  })()`);
  await ctx.waitFor(`document.querySelectorAll(".workspaces a.chat-row[data-chat-id]").length > 0`, "サイドバーの行が出る");
  // 開閉の動き（Collapse）と段階の描画が落ち着くまで待つ（閉じている間の行は並びに入らない）
  await ctx.waitFor(`(async () => { ${SIDEBAR_HELPERS} const a = rows().length; await new Promise((r) => setTimeout(r, 400)); return a > 0 && rows().length === a; })()`, "サイドバーの行が落ち着く");
}

/** 画面の中で流す式（補助の文のあとに body を流し、その値を返す） */
export const inSidebar = (body) => `(async () => { ${SIDEBAR_HELPERS} ${body} })()`;
