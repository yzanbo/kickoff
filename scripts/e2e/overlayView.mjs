// 重ねて開いたもの（ダイアログ・⌘K・ポップオーバー）を見る通しの確かめ（dialog-*・image-viewer-keys・popover-confirm・palette-open）が共通に使う式と操作
// （visible と settle は、重ねて開いたものを見ない本でも使う）

/** 上に出ているダイアログの名前を、出した順に並べる式（画面が隠れて引っ込めたものは入らない） */
export const DIALOGS = `[...document.querySelectorAll("dialog:modal")].map((d) => d.getAttribute("aria-label") ?? d.className)`;

/** selector に当たり、画面に見えている初めの要素を返す式（test は、el を見て絞る式） */
export const visible = (selector, test = "true") => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.checkVisibility() && (${test}))`;

/** ⌘K の探す欄を返す式。文言は探す対象の並びで変わるので、ダイアログの中の欄で指す */
export const PALETTE_INPUT = `document.querySelector("dialog.palette[open] .palette-input input")`;

/** ⌘K を出して text を探し、名前に wanted を含む行が選ばれるまで待つ（選んだ行の文を返す） */
export async function findInPalette(ctx, text, wanted = text) {
  await ctx.press("k", { meta: true });
  await ctx.waitFor(`document.activeElement === ${PALETTE_INPUT}`, "⌘K の探す欄にピントが来る");
  await ctx.page.send("Input.insertText", { text });
  const picked = `document.querySelector(".palette-list [role=option][aria-selected=true]")`;
  return ctx.waitFor(`${picked}?.textContent.includes(${JSON.stringify(wanted)}) && ${picked}.textContent`, `「${wanted}」が選ばれる`);
}

/** 押しても何も起きないはずの操作のあとに待つ 3 フレーム（変わるなら、この間に変わる） */
export const settle = (ctx) => ctx.eval(`(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 50); }); return 1; })()`);

/** 書きかけを持てるダイアログ（ツールパネルの DB の接続）の名前 */
export const DB_DIALOG = "DB の接続を追加";

/** 接続のダイアログの、名前の欄を返す式 */
export const DB_NAME_FIELD = `[...document.querySelectorAll("dialog.db-connection-dialog input")].find((el) => el.placeholder === "開発の DB")`;

/** ツールパネルの DB の画面を開き、接続を足すダイアログを出す（保存しないので、何も残らない） */
export async function openDbDialog(ctx) {
  await ctx.openSide(ctx.fixture.projects.alpha, "db");
  const add = visible(".db-home button, .db-list button", `/接続を(足す|追加)/.test(el.textContent + el.ariaLabel)`);
  await ctx.waitFor(add, "接続を足すボタンが出る");
  await ctx.click(add);
  await ctx.waitFor(`${DIALOGS}.join() === ${JSON.stringify(DB_DIALOG)}`, "接続のダイアログが出る");
}

/** 接続のダイアログの名前の欄に text を書く（何か書いたダイアログは、画面を替えても閉じない） */
export async function writeDbName(ctx, text) {
  await ctx.click(DB_NAME_FIELD);
  await ctx.page.send("Input.insertText", { text });
  await ctx.waitFor(`${DB_NAME_FIELD}?.value === ${JSON.stringify(text)}`, "接続の名前を書ける");
}
