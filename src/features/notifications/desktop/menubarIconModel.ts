// メニューバーのアイコンの絵（純粋。Electron に依らない）: K の矢印と、隅の状態の点・右下の更新の印を BGRA の画素に描く。
// メインには canvas がないので、線分・丸までの距離で塗る（縁は 1 画素ぶんぼかしてアンチエイリアス）。当てるのは menubarTray.ts
import type { CountedColumn, StateCounts } from "@shared/chat/stateCounts";
import { STATE_BADGE_LAYOUT } from "@shared/notifications/stateBadges";
import { menubarStateColor, type Rgb } from "./menubarColors";

/** メニューバーの印の大きさ（pt。macOS の NSStatusItem の squareLength に収まる高さ） */
export const MENUBAR_ICON_PT = 18;

type Point = readonly [number, number];
type Segment = readonly [Point, Point];

/** K の線（build/icon.svg の path と同じ線分。座標は SVG の 1024 の目盛り） */
const K_SEGMENTS: readonly Segment[] = [
  [[340, 300], [340, 724]],
  [[340, 640], [680, 300]],
  [[540, 300], [680, 300]],
  [[680, 300], [680, 440]],
  [[500, 480], [690, 724]],
];
/** K の線の太さの半分（SVG の目盛り。アプリのアイコンの 46 より細くし、18pt でも線のすき間がつぶれないようにする） */
const K_RADIUS = 40;
/** K の高さ（pt。点を置く隅に少し余白を残す） */
const K_HEIGHT_PT = 15.5;

/** 状態の点の半径・隅からの中心の距離・切り抜く半径（pt。切り抜きで点と K のあいだにすき間を作り、重なっても点が読めるようにする） */
const DOT = { radius: 2.6, inset: 2.6, cutout: 3.5 } as const;

/** 右下の更新の印（pt。Pin シリーズの AppIcon.swift の drawUpdateBadge と同じ値: 直径 10pt の丸・切り抜き 6.1・矢印 1.2 倍） */
const UPDATE = { inset: 5, cutout: 6.1, radius: 5, arrow: 1.2, lineWidth: 1.4 } as const;
/** 下向きの矢印（丸の中心からの位置。y は下が正。Pin の座標は y が上向きなので符号を返してある） */
const UPDATE_ARROW: readonly Segment[] = [
  [[0, -2.3], [0, 2.0]],
  [[-1.9, 0.1], [0, 2.0]],
  [[0, 2.0], [1.9, 0.1]],
];

export interface MenubarIconInput {
  counts: StateCounts;
  /** 新しい版がある（右下に更新の印） */
  update: boolean;
  /** メニューバーが暗いか（K と更新の印の白黒・点の色を選ぶ） */
  dark: boolean;
  /** 画面の倍率（Retina は 2） */
  scaleFactor: number;
}

export interface MenubarIconBitmap {
  width: number;
  height: number;
  scaleFactor: number;
  /** 色を使わないので、macOS にメニューバーの明るさへ合わせてもらう（点がないとき）。そのときの絵は黒で描く */
  template: boolean;
  /** 1 画素 4 バイト（B・G・R・A、アルファを掛けた値。Electron の nativeImage.createFromBitmap の形） */
  bgra: Uint8Array;
}

/** 点 p から線分 s までの距離 */
function distanceToSegment([px, py]: Point, [[ax, ay], [bx, by]]: Segment): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 縁までの距離（内側が正。pt）を、覆う割合にする（1 画素ぶんでぼかす） */
const coverage = (inside: number, scale: number): number => Math.max(0, Math.min(1, inside * scale + 0.5));

/** 隅の中心（左上が原点・y は下向き。pt） */
function cornerCenter(corner: (typeof STATE_BADGE_LAYOUT)[CountedColumn]["corner"] | "bottomRight", inset: number): Point {
  const right = corner === "topRight" || corner === "bottomRight";
  const bottom = corner === "bottomLeft" || corner === "bottomRight";
  return [right ? MENUBAR_ICON_PT - inset : inset, bottom ? MENUBAR_ICON_PT - inset : inset];
}

/** K を pt の座標に置く（高さ K_HEIGHT_PT で真ん中に） */
function kLayout(): { segments: Segment[]; radius: number } {
  const xs = K_SEGMENTS.flat().map(([x]) => x);
  const ys = K_SEGMENTS.flat().map(([, y]) => y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs) - K_RADIUS, Math.max(...xs) + K_RADIUS, Math.min(...ys) - K_RADIUS, Math.max(...ys) + K_RADIUS];
  const s = K_HEIGHT_PT / (maxY - minY);
  const ox = (MENUBAR_ICON_PT - (maxX - minX) * s) / 2 - minX * s;
  const oy = (MENUBAR_ICON_PT - (maxY - minY) * s) / 2 - minY * s;
  const at = ([x, y]: Point): Point => [ox + x * s, oy + y * s];
  return { segments: K_SEGMENTS.map(([a, b]) => [at(a), at(b)] as const), radius: K_RADIUS * s };
}

/** 描く点（0 の状態は描かない。並びは STATE_BADGE_LAYOUT の隅） */
function dotsOf(counts: StateCounts): { center: Point; column: CountedColumn }[] {
  return (Object.keys(STATE_BADGE_LAYOUT) as CountedColumn[]).filter((column) => counts[column] > 0).map((column) => ({ column, center: cornerCenter(STATE_BADGE_LAYOUT[column].corner, DOT.inset) }));
}

/** メニューバーのアイコンを描く（点がなければテンプレート画像にする） */
export function menubarIcon(input: MenubarIconInput): MenubarIconBitmap {
  const scale = input.scaleFactor;
  const size = Math.round(MENUBAR_ICON_PT * scale);
  const dots = dotsOf(input.counts);
  const template = dots.length === 0;
  const ink: Rgb = template || !input.dark ? [0, 0, 0] : [255, 255, 255];
  const k = kLayout();
  const updateCenter = cornerCenter("bottomRight", UPDATE.inset);
  const shift = ([x, y]: Point): Point => [updateCenter[0] + x * UPDATE.arrow, updateCenter[1] + y * UPDATE.arrow];
  const arrow = UPDATE_ARROW.map(([a, b]): Segment => [shift(a), shift(b)]);
  const bgra = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const p: Point = [(px + 0.5) / scale, (py + 0.5) / scale];
      // K（線の和）を、点と更新の印の周りで切り抜く
      let inkAlpha = coverage(k.radius - Math.min(...k.segments.map((s) => distanceToSegment(p, s))), scale);
      for (const dot of dots) inkAlpha *= 1 - coverage(DOT.cutout - Math.hypot(p[0] - dot.center[0], p[1] - dot.center[1]), scale);
      if (input.update) {
        const d = Math.hypot(p[0] - updateCenter[0], p[1] - updateCenter[1]);
        inkAlpha *= 1 - coverage(UPDATE.cutout - d, scale);
        // 丸から下向きの矢印を抜く（K と同じ白黒）
        const arrowAlpha = coverage((UPDATE.lineWidth * UPDATE.arrow) / 2 - Math.min(...arrow.map((s) => distanceToSegment(p, s))), scale);
        const badge = coverage(UPDATE.radius - d, scale) * (1 - arrowAlpha);
        inkAlpha += badge * (1 - inkAlpha);
      }
      // アルファを掛けた色で重ねる（K → 点）
      let [r, g, b, a] = [ink[0] * inkAlpha, ink[1] * inkAlpha, ink[2] * inkAlpha, inkAlpha];
      for (const dot of dots) {
        const cover = coverage(DOT.radius - Math.hypot(p[0] - dot.center[0], p[1] - dot.center[1]), scale);
        if (cover === 0) continue;
        const color = menubarStateColor(dot.column, input.dark);
        [r, g, b, a] = [color[0] * cover + r * (1 - cover), color[1] * cover + g * (1 - cover), color[2] * cover + b * (1 - cover), cover + a * (1 - cover)];
      }
      const i = (py * size + px) * 4;
      bgra[i] = Math.round(b);
      bgra[i + 1] = Math.round(g);
      bgra[i + 2] = Math.round(r);
      bgra[i + 3] = Math.round(a * 255);
    }
  }
  return { width: size, height: size, scaleFactor: scale, template, bgra };
}
