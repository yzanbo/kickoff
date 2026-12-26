// タスク候補の名前を書き終えたあとの動き（資料のウィンドウ・お知らせ・ピント。DOM のないテストでは見られない所）:
// .md が自動で開くのは、作った候補を Enter で決めたときだけ。フォルダの名前を書いている途中で中の候補を押すと、変わったあとの場所で開く。待つ間にツールパネルを閉じたら開かない。
// 閉じたまま同じ名前で断られたら、書き直しにせず、次に作るときに名前を書ける。待つ間に「タスク」のタブへ移ったら、戻っても欄は開かない。
// 変えられなかったら、お知らせを閉じたあと行にピントが戻る。同じ名前で断られて空にしたら、元の名前で終える。もうない行の名前を変えようとしたら知らせ、次の入力は止めない
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { MENU_HELPER } from "../sidebarView.mjs";

const PLACE = "_tasks/_candidates";
const row = (path) => `document.querySelector(${JSON.stringify(`.tasks-body [data-candidate-path="${path}"]`)})`;
const button = (label) => `document.querySelector(${JSON.stringify(`.tasks-screen button[aria-label="${label}"]`)})`;
const field = (path) => `${row(path)}?.querySelector("input.inline-name")`;
const writing = (path) => `${field(path)} && document.activeElement === ${field(path)}`;
const focused = (path) => `${row(path)} && !${field(path)} && ${row(path)}.contains(document.activeElement)`;
const DIALOG = `document.querySelector("dialog[open] .app-dialog-title")`;

const write = (ctx, text) => ctx.page.send("Input.insertText", { text });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 右クリックのメニューの項目を選ぶ（before は、メニューを開いたまま先にすること） */
async function pick(ctx, path, text, before) {
  await ctx.eval(`(async () => { ${MENU_HELPER} window.__picked = await menuItem(${row(path)}, ${JSON.stringify(text)}); return 1; })()`);
  const items = await ctx.eval(`[...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent.trim())`);
  await before?.();
  await ctx.eval(`(window.__picked.click(), 1)`);
  return items;
}

/** お知らせの題を読んで閉じる */
async function dismiss(ctx, title) {
  await ctx.waitFor(`${DIALOG}?.textContent.trim() === ${JSON.stringify(title)}`, `お知らせ「${title}」が出る`);
  await ctx.click(`document.querySelector("dialog[open] .app-dialog-actions .btn-primary")`);
  await ctx.waitFor(`${DIALOG} === null`, "お知らせが閉じる");
}

/** 資料のウィンドウが閉じきるまで待つ（閉じる途中で次の名前を書き始めると、ピントが動いて途中で決まることがある） */
async function closeDocument(ctx) {
  for (const until = Date.now() + 5000; Date.now() < until; await pause(50)) {
    const docs = await ctx.popout("docs");
    if (!docs) return;
    await docs.send("Page.close").catch(() => {});
    docs.close();
  }
  throw new Error("資料のウィンドウが閉じません");
}

/** 資料のウィンドウに出た文（text のタブが出て、中身を読み終えるまで待つ。読んだらウィンドウを閉じる。開発版では、初めて開くときの読み込みに時間がかかる） */
async function documentText(ctx, text) {
  let last = "（開いていない）";
  for (const until = Date.now() + 20_000; Date.now() < until; await pause(100)) {
    const docs = await ctx.popout("docs");
    if (!docs) continue;
    try {
      last = await docs.evaluate("document.body.innerText").catch(() => "（読み込み中）");
      if (last.includes(text) && !last.includes("読み込み中")) break;
    } finally {
      docs.close();
    }
  }
  await closeDocument(ctx);
  return last;
}

/** 資料のウィンドウが開いていないか（開くなら、決めた直後に開く。1 秒置いて見る） */
async function noDocument(ctx) {
  await pause(1000);
  const docs = await ctx.popout("docs");
  docs?.close();
  return docs === null;
}

/** 書き換える頼みのうち、part を含むものを、how（文）にする */
const patchFetch = (ctx, part, how) =>
  ctx.eval(`(() => { const real = (window.__realFetch ??= window.fetch); window.fetch = async (url, init) => { if (String(url?.url ?? url).includes(${JSON.stringify(part)}) && (init?.method ?? "GET") !== "GET") { ${how} } return real(url, init); }; return 1; })()`);
const restoreFetch = (ctx) => ctx.eval(`(window.fetch = window.__realFetch ?? window.fetch, 1)`);

const route = (ctx, rest) => `/api/projects/${ctx.fixture.projects.alpha}/${rest}`;
const tab = (name) => `[...document.querySelectorAll(".tasks-tab")].find((t) => t.textContent.replace(/[\\d\\s]/g, "") === ${JSON.stringify(name)})`;

/** 閉じたツールパネルを、タスクの画面で開き直す */
async function openTasks(ctx) {
  const module = rendererModule("src/features/projects/ui/toolPanel/toolViewOpenRequests.ts");
  await ctx.eval(`(async () => { (await import(${JSON.stringify(module)})).openToolView(${ctx.fixture.projects.alpha}, "tasks", null); return 1; })()`);
  await ctx.waitFor(`!document.querySelector("aside.tool-panel").inert`, "ツールパネルが開く");
}

const notePaths = async (ctx) => (await ctx.api("GET", route(ctx, "notes"))).entries.map((e) => e.path);

/** ノートの一覧に path が出るまで待つ（画面に候補の一覧が出ていない間に） */
async function waitForPath(ctx, path) {
  for (const until = Date.now() + 5000; Date.now() < until; await pause(100)) if ((await notePaths(ctx)).includes(path)) return;
  throw new Error(`「${path}」ができません`);
}

export default {
  name: "candidate-open-document",
  title: "タスク候補の名前を書き終えたあと、.md が開く条件・お知らせのあとのピント・もうない行の扱いが合う",
  async setup(ctx) {
    ctx.state.before = await notePaths(ctx);
    assert.ok(!ctx.state.before.some((p) => p.startsWith(`${PLACE}/`)), "決まったデータに、タスク候補はない");
    for (const title of ["通知", "別"]) await ctx.api("POST", route(ctx, "candidates"), { title, heading: "画面" });
    await ctx.page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await ctx.openSide(ctx.fixture.projects.alpha, "tasks");
    await ctx.waitFor(`(() => { const t = ${tab("タスク候補")}; if (!t) return false; const r = t.getBoundingClientRect(); return t.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`, "タスクの画面のタブが押せる所に出る");
    await ctx.click(tab("タスク候補"));
    await ctx.waitFor(row("画面/通知.md"), "候補の一覧が出る");
  },
  async act(ctx) {
    const { state } = ctx;
    // 作った候補: ほかの所を押して決めたら開かない
    await ctx.click(button("新しいタスク候補"));
    await ctx.waitFor(writing("無題のタスク候補.md"), "作った候補の名前を書き始める");
    await write(ctx, "あとで");
    await ctx.click(button("新しいフォルダ"));
    await ctx.waitFor(`${row("あとで.md")} && ${writing("名称未設定フォルダ")}`, "先の名前が決まり、フォルダの名前を書き始める");
    await ctx.press("Escape");
    state.quietBlur = await noDocument(ctx);

    // 候補の行の右クリックで名前を変える: 開かず、行にピントが戻る
    state.items = await pick(ctx, "あとで.md", "名前を変更");
    await ctx.waitFor(writing("あとで.md"), "候補の名前を書き始める");
    await write(ctx, "そのうち");
    await ctx.press("Enter");
    await ctx.waitFor(focused("そのうち.md"), "変えたあとの行にピントが戻る");
    state.quietRename = await noDocument(ctx);

    // 変えられなかった: お知らせを閉じると、行にピントが戻る
    await patchFetch(ctx, "/candidates/move", `return new Response(JSON.stringify({ error: "わざと失敗" }), { status: 500, headers: { "content-type": "application/json" } });`);
    await pick(ctx, "そのうち.md", "名前を変更");
    await ctx.waitFor(writing("そのうち.md"), "候補の名前を書き始める");
    await write(ctx, "変わらない");
    await ctx.press("Enter");
    await dismiss(ctx, "名前を変更できませんでした");
    await restoreFetch(ctx);
    await ctx.waitFor(focused("そのうち.md"), "失敗のあとも、行にピントが戻る");

    // 同じ名前で断られ、空にして Enter: もう知らせずに、元の名前で終える
    await pick(ctx, "画面/通知.md", "名前を変更");
    await ctx.waitFor(writing("画面/通知.md"), "候補の名前を書き始める");
    await write(ctx, "別");
    await ctx.press("Enter");
    await dismiss(ctx, "同じ名前があります");
    await ctx.waitFor(`${writing("画面/通知.md")} && ${field("画面/通知.md")}.value === "別"`, "書いた名前のまま書き直す");
    await ctx.press("Backspace");
    await ctx.press("Enter");
    await ctx.waitFor(focused("画面/通知.md"), "元の名前のまま終える");
    state.asked = await ctx.eval(`${DIALOG} !== null`);

    // メニューを開いている間になくなった行: 知らせて、次に作るときは名前を書ける
    await pick(ctx, "そのうち.md", "名前を変更", async () => {
      await ctx.api("POST", route(ctx, "candidates/move"), { path: "そのうち.md", title: "いつか" });
      await ctx.waitFor(row("いつか.md"), "ほかで変えた名前が一覧に出る");
    });
    await dismiss(ctx, "名前を変更できませんでした");
    await ctx.click(button("新しいフォルダ"));
    await ctx.waitFor(writing("名称未設定フォルダ-2"), "次に作ったフォルダの名前を書ける");
    await ctx.press("Escape");

    // フォルダの名前を書いている途中で、中の候補を押す
    await pick(ctx, "画面", "名前を変更");
    await ctx.waitFor(writing("画面"), "フォルダの名前を書き始める");
    await write(ctx, "見た目");
    await ctx.click(row("画面/通知.md"));
    state.moved = await documentText(ctx, "通知");
    await ctx.waitFor(row("見た目/通知.md"), "フォルダの名前が変わっている");

    // 作った候補を Enter で決める
    await ctx.click(button("新しいタスク候補"));
    await ctx.waitFor(writing("無題のタスク候補.md"), "作った候補の名前を書き始める");
    await write(ctx, "すぐ開く");
    await ctx.press("Enter");
    state.created = await documentText(ctx, "すぐ開く");

    // 決めた応答を待つ間に、ツールパネルを閉じる
    await ctx.click(button("新しいタスク候補"));
    await ctx.waitFor(writing("無題のタスク候補.md"), "作った候補の名前を書き始める");
    await patchFetch(ctx, "/candidates/move", `await new Promise((resolve) => { window.__release = resolve; });`);
    await write(ctx, "閉じる");
    await ctx.press("Enter");
    await ctx.waitFor(`typeof window.__release === "function"`, "名前の変更を頼む");
    await ctx.eval(`(document.querySelector('aside.tool-panel button[aria-label^="ツールパネルを閉じる"]').click(), 1)`);
    await ctx.waitFor(`document.querySelector("aside.tool-panel").inert`, "ツールパネルが閉じる");
    await ctx.eval(`(window.__release(), 1)`);
    await restoreFetch(ctx);
    // 変わり終えてから見る（応答が遅いと、開く前に見て「開いていない」になる）
    await ctx.waitFor(row("閉じる.md"), "名前が変わる");
    state.quietClosed = await noDocument(ctx);

    // もうある名前を書いて、ツールパネルを閉じる: 書き直しにせず、開き直して作ると名前を書ける
    await openTasks(ctx);
    await pick(ctx, "見た目/別.md", "名前を変更");
    await ctx.waitFor(writing("見た目/別.md"), "候補の名前を書き始める");
    await write(ctx, "通知");
    await ctx.eval(`(() => { const close = document.querySelector('aside.tool-panel button[aria-label^="ツールパネルを閉じる"]'); document.activeElement.blur(); close.click(); return 1; })()`);
    await dismiss(ctx, "同じ名前があります");
    await openTasks(ctx);
    await ctx.waitFor(`${row("見た目/別.md")} && !${field("見た目/別.md")}`, "書き直しの欄は残らない");
    await ctx.click(button("新しいフォルダ"));
    await ctx.waitFor(writing("名称未設定フォルダ-3"), "次に作ったフォルダの名前を書ける");
    await ctx.press("Escape");

    // 名前の変更の応答を待つ間に、ほかの行の「名前を変更」を選び、「タスク」のタブへ移る
    await patchFetch(ctx, "/candidate-folders", `await new Promise((resolve) => { window.__release = resolve; });`);
    await ctx.eval(`(delete window.__release, 1)`);
    await pick(ctx, "見た目", "名前を変更");
    await ctx.waitFor(writing("見た目"), "フォルダの名前を書き始める");
    await write(ctx, "外見");
    await ctx.press("Enter");
    await ctx.waitFor(`typeof window.__release === "function"`, "名前の変更を頼む");
    await pick(ctx, "いつか.md", "名前を変更");
    await ctx.eval(`(${tab("タスク")}.click(), 1)`);
    await ctx.waitFor(`${row("いつか.md")} === null`, "「タスク」のタブに替わる");
    await ctx.eval(`(window.__release(), 1)`);
    await restoreFetch(ctx);
    await waitForPath(ctx, `${PLACE}/外見`);
    await pause(500);
    await ctx.eval(`(${tab("タスク候補")}.click(), 1)`);
    await ctx.waitFor(row("外見/別.md"), "候補のタブに戻る");
    state.leftField = await ctx.eval(`document.querySelector(".tasks-body input.inline-name") !== null`);
  },
  async expect(ctx) {
    const { state } = ctx;
    assert.equal(state.quietBlur, true, "ほかの所を押して決めた候補は開かない");
    assert.ok(["開く", "名前を変更", "ゴミ箱に入れる…"].every((text) => state.items.includes(text)), `候補の行のメニュー: ${state.items.join("・")}`);
    assert.equal(state.quietRename, true, "名前を変えただけの候補は開かない");
    assert.equal(state.asked, false, "空にして決めたら、もう知らせない");
    assert.match(state.moved, /通知/, "中の候補が開く");
    assert.doesNotMatch(state.moved, /見つかりません/, "変わったあとの場所で開く");
    assert.match(state.created, /すぐ開く/, "作った候補を Enter で決めると開く");
    assert.equal(state.quietClosed, true, "待つ間にツールパネルを閉じたら開かない");
    assert.equal(state.leftField, false, "待つ間に離れたら、戻っても名前の欄は開かない");
    const made = (await notePaths(ctx)).filter((p) => p.startsWith(`${PLACE}/`)).map((p) => p.slice(PLACE.length + 1));
    assert.deepEqual(made.sort(), ["いつか.md", "すぐ開く.md", "閉じる.md", "外見", "外見/別.md", "外見/通知.md", "名称未設定フォルダ", "名称未設定フォルダ-2", "名称未設定フォルダ-3"].sort(), "決めた名前になっている");
  },
  async cleanup(ctx) {
    await ctx.page.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    await closeDocument(ctx);
    if (!ctx.state.before) return;
    // 置き場そのものは守られていて消せないので、中のものだけを消す
    const made = (await notePaths(ctx)).filter((p) => p.startsWith(`${PLACE}/`) && !p.slice(PLACE.length + 1).includes("/"));
    for (const path of made) {
      const { trash_id } = await ctx.api("DELETE", route(ctx, `note?path=${encodeURIComponent(path)}`));
      await ctx.api("DELETE", `/api/trash/${trash_id}`);
    }
  },
};
