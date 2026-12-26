// タスク候補の一覧で、作る・行で名前を書くときのピントと順番（DOM のないテストでは見られない所）:
// 右上のボタンで作ったフォルダは、名前を書いて Enter で決めると、ピントがボタンでなく変えたあとの行に来る。閉じたフォルダの中に作ると、フォルダが開いて入力欄にピントがある。
// 名前を書いている途中でほかのボタンを押すと、押している間は名前を変えず、離してから先の名前が決まり、次の入力欄が開いたまま残る。右クリックは、空いている所では作る 2 項目、行の上では行のメニュー。
// 候補を Enter で決めると資料のウィンドウが開くので、ここでは候補の名前を Enter で決めない（candidate-open-document.mjs が見る）
import assert from "node:assert/strict";
import { MENU_HELPER } from "../sidebarView.mjs";

const CANDIDATES = "_tasks/_candidates";
const NEW_FOLDER = "名称未設定フォルダ";
const NEW_CANDIDATE = "無題のタスク候補";

const row = (path) => `document.querySelector(${JSON.stringify(`.tasks-body [data-candidate-path="${path}"]`)})`;
const button = (label) => `document.querySelector(${JSON.stringify(`.tasks-screen button[aria-label="${label}"]`)})`;
/** その行の名前を書いていて、入力欄にピントがあるか */
const writing = (path) => `(${row(path)}?.querySelector("input.inline-name") ?? null) !== null && document.activeElement === ${row(path)}.querySelector("input.inline-name")`;
/** その行（フォルダは名前のボタン）にピントがあるか */
const focused = (path) => `${row(path)} !== null && document.activeElement !== null && !document.activeElement.matches("input") && ${row(path)}.contains(document.activeElement)`;
const expanded = (path) => `${row(path)}.querySelector("button.custom-group-name").getAttribute("aria-expanded")`;

/** 欄の文字を text に書き換える（開いたときに全体が選ばれている） */
const write = (ctx, text) => ctx.page.send("Input.insertText", { text });

/** 要素を押し、押したまま 400ms 置いてから離す（押している間に名前の変更が済むだけの間を空ける。離すまで変えないので、間の終わりの held を返す） */
async function pressAndHold(ctx, element, held) {
  const at = await ctx.eval(`(() => { const r = (${element}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const mouse = (type, event) => ctx.page.send("Input.dispatchMouseEvent", { type, ...at, ...event });
  await mouse("mouseMoved", { button: "none" });
  await mouse("mousePressed", { button: "left", clickCount: 1 });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const value = await ctx.eval(held);
  await mouse("mouseReleased", { button: "left", clickCount: 1 });
  return value;
}

/** element を右クリックして出たメニューの項目（読んだら Esc で閉じる） */
async function menuOf(ctx, element) {
  const items = await ctx.eval(`(async () => { ${MENU_HELPER} await menuItem(${element}, "新しい"); return [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent.trim()); })()`);
  await ctx.press("Escape");
  await ctx.waitFor(`document.querySelector("[role=menuitem]") === null`, "メニューが閉じる");
  return items;
}

const notePaths = async (ctx) => (await ctx.api("GET", `/api/projects/${ctx.fixture.projects.alpha}/notes`)).entries.map((e) => e.path);

export default {
  name: "candidate-names",
  title: "タスク候補の一覧で作ると行で名前を書け、終えたあとのピント・続けて押したボタン・右クリックの項目が合う",
  async setup(ctx) {
    ctx.state.before = await notePaths(ctx);
    assert.ok(!ctx.state.before.some((p) => p.startsWith(`${CANDIDATES}/`)), "決まったデータに、タスク候補はない");
    // ウィンドウが後ろにあっても、ピントが外れた知らせ（blur）が出るように
    await ctx.page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await ctx.openSide(ctx.fixture.projects.alpha, "tasks");
    const tab = `[...document.querySelectorAll(".tasks-tab")].find((t) => t.textContent.startsWith("タスク候補"))`;
    // ツールパネルが滑り出ている間は、タブがほかの欄の下にあって押せない
    await ctx.waitFor(`(() => { const t = ${tab}; if (!t) return false; const r = t.getBoundingClientRect(); return t.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`, "タスクの画面のタブが押せる所に出る");
    await ctx.click(tab);
    await ctx.waitFor(button("新しいフォルダ"), "候補のタブで、フォルダを作るボタンが出る");
  },
  async act(ctx) {
    const { state } = ctx;
    // 右上のボタンで作り、Enter で決める
    await ctx.click(button("新しいフォルダ"));
    await ctx.waitFor(writing(NEW_FOLDER), "作ったフォルダの名前を書き始める");
    await write(ctx, "画面");
    await ctx.press("Enter");
    await ctx.waitFor(focused("画面"), "変えたあとの行にピントが戻る");

    // 閉じたフォルダの中に作る
    await ctx.click(`${row("画面")}.querySelector("button.custom-group-name")`);
    await ctx.waitFor(`${expanded("画面")} === "false"`, "フォルダが閉じる");
    await ctx.click(button("新しいタスク候補（画面）"));
    await ctx.waitFor(writing(`画面/${NEW_CANDIDATE}.md`), "閉じていたフォルダの中の、作った候補の名前を書き始める");
    state.opened = await ctx.eval(expanded("画面"));
    await ctx.press("Escape");
    await ctx.waitFor(focused(`画面/${NEW_CANDIDATE}.md`), "やめても、仮の名前の行にピントが戻る");

    // 書いている途中で、右上のボタンを押す
    await ctx.click(button("新しいフォルダ"));
    await ctx.waitFor(writing(NEW_FOLDER), "2 つ目のフォルダの名前を書き始める");
    await write(ctx, "通知");
    state.heldTop = await pressAndHold(ctx, button("新しいフォルダ"), `${row("通知")} === null`);
    await ctx.waitFor(`${row("通知")} !== null && ${writing(NEW_FOLDER)}`, "先の名前が決まり、次のフォルダの名前を書き始める");

    // 書いている途中で、フォルダの行のボタンを押す
    await write(ctx, "設定");
    state.heldRow = await pressAndHold(ctx, button("新しいタスク候補（画面）"), `${row("設定")} === null`);
    await ctx.waitFor(`${row("設定")} !== null && ${writing(`画面/${NEW_CANDIDATE}-2.md`)}`, "先の名前が決まり、番号の付いた候補の名前を書き始める");
    await ctx.press("Escape");
    await ctx.waitFor(focused(`画面/${NEW_CANDIDATE}-2.md`), "候補の行にピントが戻る");

    state.menus = {
      blank: await menuOf(ctx, `document.querySelector(".tasks-body")`),
      folder: await menuOf(ctx, row("画面")),
      empty: await menuOf(ctx, `[...document.querySelectorAll(".tasks-body .task-list-note")].find((p) => p.textContent.includes("候補はありません"))`),
    };
  },
  async expect(ctx) {
    const { state } = ctx;
    assert.equal(state.opened, "true", "中に作ったフォルダは開く");
    assert.equal(state.heldTop, true, "ボタンを押している間は、名前を変えない（右上のボタン）");
    assert.equal(state.heldRow, true, "ボタンを押している間は、名前を変えない（フォルダの行のボタン）");
    const create = ["新しいタスク候補", "新しいフォルダ"];
    assert.deepEqual(state.menus.blank, create, "空いている所のメニュー");
    assert.deepEqual(state.menus.folder, [...create, "名前を変更", "ゴミ箱に入れる…"], "フォルダのメニュー");
    assert.deepEqual(state.menus.empty, state.menus.folder, "「候補はありません」は、そのフォルダのメニュー");
    const made = (await notePaths(ctx)).filter((p) => p.startsWith(`${CANDIDATES}/`)).map((p) => p.slice(CANDIDATES.length + 1));
    assert.deepEqual(made.sort(), ["画面", `画面/${NEW_CANDIDATE}.md`, `画面/${NEW_CANDIDATE}-2.md`, "設定", "通知"].sort(), "作ったものだけが、決めた名前である");
  },
  async cleanup(ctx) {
    await ctx.page.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    if (!ctx.state.before) return;
    // 作った候補とフォルダをゴミ箱に入れ、ゴミ箱からも消す（置き場そのものは守られていて消せないので、空のまま残る）
    const made = (await notePaths(ctx)).filter((p) => p.startsWith(`${CANDIDATES}/`) && !p.slice(CANDIDATES.length + 1).includes("/"));
    for (const path of made) {
      const { trash_id } = await ctx.api("DELETE", `/api/projects/${ctx.fixture.projects.alpha}/note?path=${encodeURIComponent(path)}`);
      await ctx.api("DELETE", `/api/trash/${trash_id}`);
    }
  },
};
