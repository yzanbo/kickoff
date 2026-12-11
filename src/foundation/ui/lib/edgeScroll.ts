/**
 * ドラッグ中に、スクロールできる欄の端へ寄せたときの 1 フレームのスクロール量（app/dragAutoScroll.ts）。
 * 端から zone の内側に入ると動き始め、端に近いほど速い（いちばん端で maxStep。2 乗で、入ったばかりはゆっくり）。
 * pos は位置（縦なら clientY）、start / end は欄の端（縦なら上・下）。前へ戻すなら負、先へ進めるなら正、端の範囲の外なら 0
 */
export function edgeScrollStep(pos: number, start: number, end: number, { zone = EDGE_ZONE_PX, maxStep = EDGE_MAX_STEP_PX } = {}): number {
  const size = end - start;
  if (size <= 0) return 0;
  // 小さな欄では端の範囲を欄の 4 分の 1 までにする（上と下の範囲が重なって、真ん中でも動き続けないように）
  const range = Math.min(zone, size / 4);
  if (range <= 0) return 0;
  const speed = (dist: number) => {
    const t = (range - Math.max(0, dist)) / range;
    return Math.max(1, Math.round(maxStep * t * t));
  };
  if (pos < start + range) return -speed(pos - start);
  if (pos > end - range) return speed(end - pos);
  return 0;
}

/** 端の範囲の幅（px） */
const EDGE_ZONE_PX = 48;
/** いちばん端での 1 フレームのスクロール量（px） */
export const EDGE_MAX_STEP_PX = 20;
