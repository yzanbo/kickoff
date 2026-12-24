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
 * leave() でウィンドウの外へ出し、drop(el, frac) で落とし、end() でやめる。dropMarks() はいま出ている落とし先の印（クラスと data-drop）を持つ要素。
 * dragFromOtherWindow(ids) は、ほかのウィンドウからそのチャットを運んできたところから始める（このウィンドウには dragstart も dragend も来ず、中身は落としたときにだけ読める）
 */
export const DRAG_HELPERS = `
  const DROP_MARKS = ".drop-target, .drop-blocked, .chat-drop-over, .chat-drop-blocked, [data-drop]";
  const dropMarks = () => [...document.querySelectorAll(DROP_MARKS)].filter((el) => !el.closest("[inert]"));
  const drag = (from, data = new DataTransfer()) => {
    from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
    return carrying(data, () => from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data })));
  };
  const dragFromOtherWindow = (ids) => {
    const data = new DataTransfer();
    data.setData("application/x-kickoff-run", ids.join(","));
    return carrying(data, () => {});
  };
  const carrying = (data, finish) => {
    let prev = null;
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
      async leave() {
        send(prev, "dragleave", 0.5, { relatedTarget: null });
        prev = null;
        await frame();
        await frame();
      },
      async drop(el, frac = 0.5) {
        send(el, "drop", frac);
        finish();
        await frame();
      },
      async end() {
        finish();
        await frame();
      },
    };
  };
`;

/**
 * 画面の中で使う、印の出ている落とし先の名前（DRAG_HELPERS のあとに置く）。marked() はいま印の出ている落とし先の名前を並べ替えたもの:
 * サイドバーのページの中は「p<プロジェクト ID>/…」（グループは名前・まとまりの中のアーカイブ済みはそのまとまりの名前・タスク別の見出しはその名前）、
 * 行は「row:<行のキー>:<線の向き>」、丸は「dot:<プロジェクト名>」、ボードは「lane:<レーンの名前>」「column:<レーンの名前>/<グループの ID か none>」
 */
export const DROP_NAMES = `
  const pageOf = (el) => "p" + (el.closest(".workspace-page")?.dataset.projectId ?? "-");
  const groupName = (el) => el?.querySelector(":scope > .custom-group-head .custom-group-name")?.textContent.trim() ?? "-";
  const laneName = (el) => el.closest(".board-lane")?.querySelector(".board-lane-label")?.textContent.trim() ?? "-";
  const dropName = (el) =>
    el.matches(".workspace-dot") ? "dot:" + el.title.split("（")[0]
    : el.matches(".workspace-page") ? "page:" + el.dataset.projectId
    : el.matches(".nested-archive") ? pageOf(el) + "/archive-in:" + groupName(el.parentElement.closest(".custom-group"))
    : el.matches(".archive-drop.ghost") ? pageOf(el) + "/archive-ghost"
    : el.matches(".archive-drop") ? pageOf(el) + "/archive"
    : el.matches(".restore-drop") ? pageOf(el) + "/restore"
    : el.matches(".custom-group") ? pageOf(el) + "/group:" + groupName(el)
    : el.matches(".sidebar-task-drop") ? pageOf(el) + "/task:" + (el.querySelector(".status-group-label")?.textContent.trim() ?? "-")
    : el.matches("li.chat-row-item") ? "row:" + el.dataset.rowKey + ":" + el.dataset.drop
    : el.matches(".board-lane") ? "lane:" + laneName(el)
    : el.matches(".board-column") ? "column:" + laneName(el) + "/" + (el.dataset.groupId ?? "none")
    : el.className;
  const marked = () => dropMarks().map(dropName).sort();
`;

/**
 * 画面の中で使う、確かめの画面に答える補助（answer(label) は確かめが出るまで待ち、label の押しボタンを押して、閉じるまで待つ。確かめの見出しを返す）
 */
export const ANSWER_HELPER = `
  const answer = async (label) => {
    ${until(`document.querySelector("dialog[open] .app-dialog-title")`, "確かめが出る")}
    const dialog = document.querySelector("dialog[open]");
    const title = dialog.querySelector(".app-dialog-title").textContent.trim();
    [...dialog.querySelectorAll("button")].find((b) => b.textContent.trim() === label).click();
    ${until(`!document.querySelector("dialog[open] .app-dialog-title")`, "確かめが閉じる")}
    return title;
  };
`;

/** 画面の中で使う、右クリックのメニューの補助（menuItem(el, text) は el を右クリックし、名前に text を含む項目が出るまで待って、その項目を返す） */
export const MENU_HELPER = `
  const menuItem = async (el, text) => {
    const { left, top } = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left + 10, clientY: top + 10 }));
    const find = () => [...document.querySelectorAll("[role=menuitem]")].find((m) => m.textContent.includes(text));
    ${until("find()", "右クリックのメニューに、押す項目が出る")}
    return find();
  };
`;

/** 画面の中で、条件が真になるまで待つ文（longList.mjs の until。5 秒で投げる） */
export { until };

/**
 * API で読んだチャットが want を満たすまで待ち、そのチャットを返す（落としたあと、画面が頼んだ書き換えがコアに届くまで。5 秒で投げる）
 */
export async function chatUntil(ctx, chatId, want, label) {
  let chat = null;
  for (let i = 0; i < 100; i++) {
    chat = (await ctx.api("GET", `/api/chats/${chatId}`)).chat;
    if (want(chat)) return chat;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`5 秒待っても「${label}」になりません（group_id ${chat?.group_id}・archived_at ${chat?.archived_at}・task ${JSON.stringify(chat?.task ?? null)}）`);
}

/**
 * alpha（hash を渡せばその画面）を開き、ビュー「標準」に view（見え方の項目の一部）を重ねて当て、folds（開閉のキー）を開いて、行が出るまで待つ
 * （local は開く前に置く localStorage。下書きなど）
 */
export async function openSidebar(ctx, view = {}, folds = [], hash = `#/projects/${ctx.fixture.projects.alpha}`, local = {}) {
  await ctx.open(hash, local);
  await ctx.eval(`(async () => {
    ${STORAGE_IMPORTS}
    ${until("s.readSetting(k.sidebar.viewSelected)", "サイドバーのビューが当たる")}
    (await import(${JSON.stringify(rendererModule("src/features/sidebar/ui/viewSettings.ts"))})).applySidebarView(${JSON.stringify(view)});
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
