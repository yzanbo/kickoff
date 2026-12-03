// 窓を置く位置と大きさの計算（Electron に依らないのでテストできる。画面の作業領域は popouts.ts が screen から渡す）。
// 作業領域 = 画面からメニューバーと Dock を除いた所（Electron の Display.workArea）。単位はどれも画面の px（Retina でも point）

/** 位置と大きさ（Electron の Rectangle と同じ形） */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** 開くときの大きさと、分かっていれば位置（位置がなければ作業領域の真ん中に置く） */
export type Placement = Size & Partial<Pick<Rect, "x" | "y">>;

/** min〜max に収める（入りきらなければ min = 左・上の端をそろえる。信号機ボタンと上の帯を画面の外に出さないため） */
export const clampInto = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

/** 大きさを作業領域に収める（窓の最小より小さくはしない。最小も入らない狭い画面では最小のまま、はみ出す分は右と下に出す） */
export function fitSize(size: Size, area: Rect, min: Size): Size {
  return {
    width: Math.round(Math.max(min.width, Math.min(size.width, area.width))),
    height: Math.round(Math.max(min.height, Math.min(size.height, area.height))),
  };
}

/** 位置と大きさを作業領域に収める（入らなければ縮め、はみ出す分だけずらす。Electron は整数でない位置を受けないので丸める） */
export function fitRect(rect: Rect, area: Rect, min: Size): Rect {
  const size = fitSize(rect, area, min);
  return {
    x: Math.round(clampInto(rect.x, area.x, area.x + area.width - size.width)),
    y: Math.round(clampInto(rect.y, area.y, area.y + area.height - size.height)),
    ...size,
  };
}

/** 作業領域の真ん中に置く（大きさは収めてから。Electron が位置なしで開くときと同じ置き方を、収めた大きさで行う） */
export function centerIn(size: Size, area: Rect, min: Size): Rect {
  const fitted = fitSize(size, area, min);
  return fitRect({ x: area.x + (area.width - fitted.width) / 2, y: area.y + (area.height - fitted.height) / 2, ...fitted }, area, min);
}

/** 開く位置と大きさ（位置があればその作業領域に収め、なければ作業領域の真ん中に置く） */
export function placeIn(placement: Placement, area: Rect, min: Size): Rect {
  const { x, y, width, height } = placement;
  return x === undefined || y === undefined ? centerIn({ width, height }, area, min) : fitRect({ x, y, width, height }, area, min);
}
