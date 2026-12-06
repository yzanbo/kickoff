// 修飾キーを 2 回押したか（⇧⇧ など）の見分け。画面（Kickoff の文書で押したキー）とメイン（ページ・図など入れ子の文書で押したキー）が同じ決まりで数える。
// 決まり: 修飾キーだけを 押す → 離す → 押す → 離す の、どの間も TAP_GAP_MS 以内のときだけ数え、2 回目に離したときに知らせる。
// 押す前の TAP_QUIET_MS 以内にほかのキーを押していたら数えない（文字を打っている途中の ⇧ を拾わない）。間にほかのキー・ほかの修飾キーが入ったら数え直す。
// 日本語入力の変換中のキーは数えない。左右の修飾キーは分けない。値は決め打ち（広く使われている IDE の、2 回押しを見分ける値と同じ）

/** 2 回押せる修飾キー（mod は Mac で ⌘。左右は分けない） */
export const TAP_MODIFIERS = ["ctrl", "alt", "shift", "mod"] as const;
export type TapModifier = (typeof TAP_MODIFIERS)[number];

/** 押す・離すの間の上限（ミリ秒） */
export const TAP_GAP_MS = 300;
/** 1 回目に押す前に、ほかのキーを押していてはいけない時間（ミリ秒） */
export const TAP_QUIET_MS = 100;

/** 見分けに渡すキーの知らせ（key は KeyboardEvent の key。time はミリ秒） */
export interface TapKey {
  type: "down" | "up";
  key: string;
  time: number;
  /** 日本語入力の変換中 */
  composing?: boolean;
  /** 押し続けの繰り返し */
  repeat?: boolean;
}

/** マウス・トラックパッドで押したことの知らせ（ほかのキーと同じく数え直す。⇧クリック・⌘クリックを続けて 2 回しても ⇧⇧・⌘⌘ にしない） */
export const pointerTapKey = (time: number): TapKey => ({ type: "down", key: "Unidentified", time });

/** KeyboardEvent の key → 修飾キー（Mac は ⌘ が mod・⌃ が ctrl。ほかは Ctrl が mod） */
function modifierOf(key: string, mac: boolean): TapModifier | null {
  if (key === "Shift") return "shift";
  if (key === "Alt") return "alt";
  if (key === "Meta") return mac ? "mod" : null;
  if (key === "Control") return mac ? "ctrl" : "mod";
  return null;
}

/** 数えている途中（down1 = 1 回目を押した・up1 = 1 回目を離した・down2 = 2 回目を押した） */
type TapState = { phase: "idle" } | { phase: "down1" | "up1" | "down2"; mod: TapModifier; at: number };

/** 修飾キーを 2 回押したかを見分ける関数を作る（キーの知らせを順に渡すと、2 回目に離したときにその修飾キーを返す。ほかは null） */
export function createDoubleTap(mac = true): (key: TapKey) => TapModifier | null {
  let state: TapState = { phase: "idle" };
  // 最後にほかのキー（修飾キーでないキー・変換中のキー・一緒に押したほかの修飾キー）を押した時刻
  let otherAt = Number.NEGATIVE_INFINITY;

  const start = (mod: TapModifier, at: number) => {
    state = at - otherAt < TAP_QUIET_MS ? { phase: "idle" } : { phase: "down1", mod, at };
  };

  return (key) => {
    const mod = key.composing ? null : modifierOf(key.key, mac);
    if (mod === null) {
      if (key.type === "down") otherAt = key.time;
      state = { phase: "idle" };
      return null;
    }
    if (key.repeat) return null;
    if (state.phase === "idle") {
      if (key.type === "down") start(mod, key.time);
      return null;
    }
    const inTime = key.time - state.at <= TAP_GAP_MS;
    if (mod !== state.mod) {
      // ほかの修飾キーと一緒に押した（⇧⌘ など）: 数え直す。離したほうは何もしない
      if (key.type === "down") otherAt = key.time;
      state = { phase: "idle" };
      return null;
    }
    if (state.phase === "down1") state = key.type === "up" && inTime ? { phase: "up1", mod, at: key.time } : { phase: "idle" };
    else if (state.phase === "up1") {
      if (key.type === "down" && inTime) state = { phase: "down2", mod, at: key.time };
      else if (key.type === "down") start(mod, key.time);
      else state = { phase: "idle" };
    } else {
      state = { phase: "idle" };
      if (key.type === "up" && inTime) return mod;
    }
    return null;
  };
}
