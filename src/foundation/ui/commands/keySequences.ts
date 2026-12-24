// 2 回押すキーを走らせる（どこでも効く操作だけ）。殻（useCommandShortcuts）が、ほかのキーより先に捕捉の段階で渡す。
// 2 つ続けるキー（⌘K ⌘S）: 1 つ目を押したら、2 つ目が来るまで待つ（時間切れはない）。待つ間は殻が画面の下に出し（shell/keyWaitHint.ts）、2 つ目はエディタ・ターミナル・入力欄より先に受ける。
// Esc でやめ、合わないキーを押したらやめてそのキーは捨てる（欄に入れない・ほかの操作も動かさない）。修飾キーだけを押しても待ち続ける。
// 修飾キー 2 回（⇧⇧）: @shared/foundation/doubleTap の決まりで数え、2 回目に離したときに走らせる（作ったキーの知らせ = 入れ子の文書から渡し直したキーは数えない。
// 入れ子の文書の中で押したキーはメインが数えて知らせる: shell/appMenu.ts）
import { createDoubleTap, pointerTapKey, type TapKey, type TapModifier } from "@shared/foundation/doubleTap";
import { IS_MAC, isComposing, isModifierKey, type KeyInput } from "@/foundation/ui/lib/keys";
import { createCell } from "@/foundation/ui/store";
import { commands, currentKeysOf, isCommand, readKeyOverrides, type Command, type CommandContext, type KeyEntry, type KeyOverrides } from "./commands";
import { matchKey, type KeyCombo } from "./keyCombo";
import { samePress } from "./keyNotations";
import { doubleTapOf, splitSteps } from "./keySteps";
import { behindDialog, runFirstMatch } from "./runCommands";
import type { MainCommandRequest } from "./mainWindowRequests";

/** 2 つ目を待っている、2 つ続けるキーの 1 つ目（待っていなければ null。メインに待っていることを伝える: shell/appMenu.ts） */
export const pendingStep = createCell<KeyCombo | null>(null);

/** どこでも効く操作の、いまの 2 つ続けるキー（修飾キー 2 回は除く）の 1 つ目と 2 つ目 */
function sequencesOf(command: Command, overrides: KeyOverrides): { combo: KeyCombo; first: KeyCombo; second: KeyCombo }[] {
  return currentKeysOf(command, overrides).flatMap((combo) => {
    const [first, second] = splitSteps(combo);
    return first !== undefined && second !== undefined && doubleTapOf(combo) === null ? [{ combo, first, second }] : [];
  });
}

/** どこでも効く操作のいまの 2 回押すキーの、2 つ続けるキーの 1 つ目と、修飾キー 2 回の修飾キー（入れ子の文書の中でも先に受けるようメインに渡す: shell/appMenu.ts） */
export function sequenceKeysOf(list: readonly KeyEntry[], overrides: KeyOverrides): { firstSteps: KeyCombo[]; taps: TapModifier[] } {
  const firstSteps: KeyCombo[] = [];
  const taps = new Set<TapModifier>();
  for (const entry of list) {
    if (!isCommand(entry)) continue;
    for (const { first } of sequencesOf(entry, overrides)) if (!firstSteps.some((f) => samePress(f, first))) firstSteps.push(first);
    for (const combo of currentKeysOf(entry, overrides)) {
      const mod = doubleTapOf(combo);
      if (mod !== null) taps.add(mod);
    }
  }
  return { firstSteps, taps: [...taps] };
}

/** 押したキーが、どこでも効く操作の 2 つ続けるキーの 1 つ目なら、その 1 つ目（なければ null。ダイアログの後ろの画面の操作は、2 つ目を押しても走らないので待たない） */
function sequenceStartOf(e: KeyInput, ctx: CommandContext, list: readonly KeyEntry[], overrides: KeyOverrides, mac: boolean): KeyCombo | null {
  for (const entry of list) {
    if (!isCommand(entry)) continue;
    const hit = sequencesOf(entry, overrides).find(({ first }) => matchKey(e, first, mac));
    if (hit && !behindDialog(entry, ctx)) return hit.first;
  }
  return null;
}

/** 1 つ目 first のあとに押したキー e に合う、その操作のいまのキー（runFirstMatch に渡す） */
const secondStepMatch = (first: KeyCombo, e: KeyInput, overrides: KeyOverrides, mac: boolean) => (command: Command) =>
  sequencesOf(command, overrides).find((s) => samePress(s.first, first, mac) && matchKey(e, s.second, mac))?.combo;

/** その修飾キーを 2 回押すキーを持つ操作のいまのキー（runFirstMatch に渡す） */
const doubleTapMatch = (mod: TapModifier, overrides: KeyOverrides) => (command: Command) => currentKeysOf(command, overrides).find((combo) => doubleTapOf(combo) === mod);

/** 2 つ目を待つのをやめる */
export const stopWaiting = (): void => pendingStep.set(null);

/**
 * 押したキーを 2 つ続けるキーとして扱う（扱ったら true。呼んだ側はキーを止める）: 待っていれば 2 つ目として合う操作を走らせる（合わなければ捨てる。Esc はやめるだけ）。
 * 待っていなければ、1 つ目に合えば待ち始める。押し続けの繰り返し・変換中のキーでは待ち始めない（待っている間の繰り返しは止めて待ち続ける）
 */
export function runSequenceKey(
  e: KeyInput,
  ctx: CommandContext,
  list: readonly KeyEntry[] = commands.items(),
  mac = IS_MAC,
  toMain?: (request: MainCommandRequest) => void,
): boolean {
  const first = pendingStep.get();
  if (first !== null) {
    if (isModifierKey(e)) return false;
    // 1 つ目を押し続けた繰り返しは止めるだけで待ち続ける（2 つ目にすると、少し長く押しただけでやめになる）
    if (e.repeat) return true;
    stopWaiting();
    if (e.key !== "Escape") runFirstMatch(list, ctx, secondStepMatch(first, e, readKeyOverrides(), mac), toMain);
    return true;
  }
  if (e.repeat || isComposing(e)) return false;
  const start = sequenceStartOf(e, ctx, list, readKeyOverrides(), mac);
  if (start === null) return false;
  pendingStep.set(start);
  return true;
}

/** 修飾キー 2 回の操作を走らせる（走らせたら true。入れ子の文書の中で押したのをメインが数えたときも、これを呼ぶ） */
export const runDoubleTap = (mod: TapModifier, ctx: CommandContext, list: readonly KeyEntry[] = commands.items(), toMain?: (request: MainCommandRequest) => void): boolean =>
  runFirstMatch(list, ctx, doubleTapMatch(mod, readKeyOverrides()), toMain);

/** このウィンドウの文書で押したキーを数える（ウィンドウに 1 つ） */
const countTap = createDoubleTap(IS_MAC);

/** 修飾キーを 2 回押したかを数える知らせ（keydown・keyup）。作ったキーの知らせ（入れ子の文書から渡し直したもの）は数えない */
export function tapKeyOf(e: KeyboardEvent): TapKey | null {
  if (!e.isTrusted) return null;
  return { type: e.type === "keyup" ? "up" : "down", key: e.key, time: e.timeStamp, composing: e.isComposing, repeat: e.repeat };
}

/** マウス・トラックパッドで押したら数え直す（⇧クリック・⌘クリックの選び方を続けても ⇧⇧・⌘⌘ を走らせない） */
export function interruptDoubleTap(e: PointerEvent): void {
  if (e.isTrusted) countTap(pointerTapKey(e.timeStamp));
}

/** キーの知らせを数え、修飾キー 2 回になったら、その操作を走らせる（走らせたら true） */
export function feedDoubleTap(e: KeyboardEvent, ctx: () => CommandContext): boolean {
  const key = tapKeyOf(e);
  const mod = key ? countTap(key) : null;
  return mod !== null && runDoubleTap(mod, ctx());
}
