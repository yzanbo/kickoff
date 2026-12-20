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

/**
 * 画面の中で使うドラッグの補助の文（SIDEBAR_HELPERS のあとに置く）。drag(from) は from からドラッグを始め、over(el, frac) で el に重ね
 * （前に重ねた要素へ dragleave を、el へ dragenter・dragover を、本物のブラウザと同じ順と relatedTarget で送る。frac は el の高さのどこか）、
 * drop(el, frac) で落とし、end() でやめる。dropMarks() はいま出ている落とし先の印（クラスと data-drop）を持つ要素
 */
export const DRAG_HELPERS = `
  const DROP_MARKS = ".drop-target, .drop-blocked, .chat-drop-over, .chat-drop-blocked, [data-drop]";
  const dropMarks = () => [...document.querySelectorAll(DROP_MARKS)].filter((el) => !el.closest("[inert]"));
  const drag = (from, data = new DataTransfer()) => {
    let prev = null;
    from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
    const at = (el, frac) => { const r = el.getBoundingClientRect(); return { clientX: r.left + Math.min(30, r.width / 2), clientY: r.top + r.height * frac }; };
    const send = (el, type, frac, extra = {}) => { const ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...at(el, frac), ...extra }); el.dispatchEvent(ev); return ev; };
    return {
      async over(el, frac = 0.5) {
        if (prev && prev !== el) send(prev, "dragleave", frac, { relatedTarget: el });
        if (prev !== el) send(el, "dragenter", frac, { relatedTarget: prev });
        const ev = send(el, "dragover", frac);
        prev = el;
        await frame();
        await frame();
        return ev.defaultPrevented;
      },
      async drop(el, frac = 0.5) {
        send(el, "drop", frac);
        from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
        await frame();
      },
      async end() {
        from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
        await frame();
      },
    };
  };
`;

/** 画面の中で、条件が真になるまで待つ文（longList.mjs の until。5 秒で投げる） */
export { until };

/**
 * alpha（hash を渡せばその画面）を開き、ビュー「標準」に view（見え方の項目の一部）を重ねて当て、folds（開閉のキー）を開いて、行が出るまで待つ
 * （local は開く前に置く localStorage。下書きなど）
 */
export async function openSidebar(ctx, view = {}, folds = [], hash = `#/projects/${ctx.fixture.projects.alpha}`, local = {}) {
  await ctx.open(hash, local);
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

/** inSidebar に、ドラッグの補助の文も足したもの */
export const inSidebarDrag = (body) => inSidebar(`${DRAG_HELPERS} ${body}`);
