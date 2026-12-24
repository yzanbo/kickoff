// 開発版の画面に、本物のマウスとキーを送る補助（CDP の Input。ウィンドウが後ろにあっても届くので、前に出さない）。通しの確かめ（scripts/e2e/run.mjs）が使う

/** キーの名前から CDP の code と仮想キーの番号（押すキーを足すときはここに） */
const KEYS = {
  ",": ["Comma", 188],
  Enter: ["Enter", 13],
  Escape: ["Escape", 27],
  ArrowDown: ["ArrowDown", 40],
  ArrowUp: ["ArrowUp", 38],
  Tab: ["Tab", 9],
  Backspace: ["Backspace", 8],
};

/** 修飾キー（{ meta, shift, alt, ctrl }）を CDP の番号に */
const modifierBits = ({ meta = false, shift = false, alt = false, ctrl = false }) => (alt ? 1 : 0) | (ctrl ? 2 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0);

/** 外したときに、測り直して押す回数の上限 */
const MAX_TRIES = 5;

/** 画面に置く、押した瞬間を見る関数の名前 */
const PRESS = "__kickoffPress";

/**
 * 押す場所を測る式（真ん中の場所を返す。ほかの物に隠れていれば null）。開いた直後の欄は、あとから届いた中身に押されて動くので、続く 3 フレームで
 * 動かなくなるまで待つ（動き続けるものは 60 フレームであきらめる。秒で数えると、Mac が重いときに数フレームしか見ないうちにあきらめる）。
 * それでも、測ってから押すまでに動くことがあるので、押した瞬間にその要素の上にいるかを見て、いなければ、押したことを画面に伝えない。
 * window[PRESS]() は見るのをやめ、"hit"（当たった）・"missed"（外した）・"unseen"（押したことが画面に届いていない）のどれかを返す。
 * 埋め込みのページの中を押したことはこの画面には届かないので、届かなくても当たったことにする
 */
const aim = (element) => `(async () => {
  const find = () => ${element};
  const place = () => {
    const el = find();
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const { x, y, width, height } = el.getBoundingClientRect();
    const at = { x: x + width / 2, y: y + height / 2 };
    const top = document.elementFromPoint(at.x, at.y);
    return { at, open: el.contains(top), embedded: ["IFRAME", "WEBVIEW"].includes(top?.tagName) };
  };
  let now = place();
  for (let still = 0, frames = 0; still < 3 && frames < 60; frames += 1) {
    await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 50); });
    const next = place();
    still = next.at.x === now.at.x && next.at.y === now.at.y ? still + 1 : 0;
    now = next;
  }
  if (!now.open) return null;
  let result = null;
  const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"];
  const watch = (e) => {
    if (result === null && e.type === "pointerdown") result = find()?.contains(e.target) ? "hit" : "missed";
    if (result === "missed") {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  for (const type of types) window.addEventListener(type, watch, true);
  window.${PRESS} = () => {
    for (const type of types) window.removeEventListener(type, watch, true);
    return result ?? (now.embedded ? "hit" : "unseen");
  };
  return now.at;
})()`;

/**
 * 画面の要素（element は、要素を返す式）の真ん中を、マウスの左ボタンで押す。押す瞬間に場所がずれて外したら、測り直して押す。
 * 押したことが画面に届いていなければ断る（押せたことにして進むと、あとの待ちで落ち、どこで外れたか分からない）。
 * times は続けて押す回数（2 ならダブルクリック）。修飾キーは press と同じ。el.click() と違い、押した知らせ（pointerdown）が出て、ピントも利用者が押したときと同じに動く。
 * 押したあとは、マウスをウィンドウの外へ戻す（出てきたものに乗った扱いにしないように）
 */
export async function click(page, element, { times = 1, ...mods } = {}) {
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const at = await page.evaluate(aim(element));
    if (!at) throw new Error(`押す所が、ほかの物に隠れています: ${element}`);
    const mouse = (type, event) => page.send("Input.dispatchMouseEvent", { type, ...at, modifiers: modifierBits(mods), ...event });
    await mouse("mouseMoved", { button: "none" });
    for (let clickCount = 1; clickCount <= times; clickCount += 1) {
      await mouse("mousePressed", { button: "left", clickCount });
      await mouse("mouseReleased", { button: "left", clickCount });
    }
    // 押して画面を読み込み直したときは、見る関数ごとなくなっている（押せている）
    const result = await page.evaluate(`window.${PRESS}?.() ?? "hit"`);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: -1, y: -1 });
    if (result === "hit") return;
    if (result === "unseen") throw new Error(`押したことが画面に届いていません: ${element}`);
  }
  throw new Error(`押す所が動き続けて、${MAX_TRIES} 回とも外しました: ${element}`);
}

/**
 * 画面にキーを押す。key は 1 文字か KEYS の名前。修飾キーは { meta, shift, alt, ctrl }。修飾キーなしの 1 文字は文字として入る
 */
export async function press(page, key, mods = {}) {
  const modifiers = modifierBits(mods);
  const [code, keyCode] = KEYS[key] ?? (/^[a-z]$/i.test(key) ? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)] : /^[0-9]$/.test(key) ? [`Digit${key}`, key.charCodeAt(0)] : ["", 0]);
  const text = key.length === 1 && !mods.meta && !mods.ctrl ? key : undefined;
  await page.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code, modifiers, windowsVirtualKeyCode: keyCode, text });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers, windowsVirtualKeyCode: keyCode });
}
