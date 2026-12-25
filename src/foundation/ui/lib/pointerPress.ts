// いま押している要素の見張り（押し始めてから離すまで）と、離すのを待つ関数。ウィンドウ全体で 1 つ。使う側は、押される前に watchPress を呼んでおく

let pressed: EventTarget | null = null;
let watching = false;

/** 見張りを始める（何度呼んでもよい） */
export function watchPress(): void {
  if (watching) return;
  watching = true;
  window.addEventListener("pointerdown", (e) => (pressed = e.target), true);
  for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, () => (pressed = null), true);
}

/**
 * いま押している要素（押していなければ null）。ボタン・タブでない所（ピントを受けない要素）を押すとピントの移り先がないので、外れた先をこれで決める。
 * 押した瞬間（mousedown の既定の動き）にピントが外れるので、離したら消す（時間では消さない）
 */
export const pressedTarget = (): EventTarget | null => pressed;

/**
 * 押しているボタンを離し、その click が済むまで待つ（押していなければ待たない）。ピントが外れたのをきっかけに画面を作り直す前に使う:
 * ピントは押した瞬間に外れ、click は離したときに出るので、その間に押した要素がなくなると click が届かない。
 * ウィンドウの外で離すと pointerup が来ないことがあるので、押さずに動いた（buttons が 0）のも離したとみなす
 */
export function afterPress(): Promise<void> {
  if (pressed === null) return Promise.resolve();
  return new Promise((resolve) => {
    const end = () => {
      for (const type of ["pointerup", "pointercancel"] as const) window.removeEventListener(type, end, true);
      window.removeEventListener("pointermove", onMove, true);
      pressed = null;
      // click は pointerup と同じ回に出るので、次の回まで待つ
      setTimeout(resolve, 0);
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons === 0) end();
    };
    for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, end, true);
    window.addEventListener("pointermove", onMove, true);
  });
}
