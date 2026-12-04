import type { IconCrop } from "@shared/projects/icon";

/** 元の画像の大きさ（px。範囲を選び直すために持つ、長い辺を縮めたあとの画像） */
export interface ImageSize {
  width: number;
  height: number;
}

/** 拡大の上限（短い辺の何分の 1 まで寄れるか。それより狭い範囲は 128px に引き伸ばすと粗くなるだけ） */
const MAX_ZOOM = 8;

/** 拡大のつまみの端 */
export const ZOOM_RANGE = { min: 1, max: MAX_ZOOM } as const;

const shortSide = (img: ImageSize) => Math.min(img.width, img.height);

/** 長い辺を max に収めた大きさ（小さければそのまま。縦横の比は保つ） */
export function fitSide(img: ImageSize, max: number): ImageSize {
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  return { width: Math.max(1, Math.round(img.width * scale)), height: Math.max(1, Math.round(img.height * scale)) };
}

/** 範囲を画像の中に収める（大きさは短い辺から拡大の上限まで、位置は画像からはみ出さない） */
export function clampCrop(crop: IconCrop, img: ImageSize): IconCrop {
  const max = shortSide(img);
  const size = Math.min(max, Math.max(crop.size, max / MAX_ZOOM));
  const x = Math.min(Math.max(crop.x, 0), img.width - size);
  const y = Math.min(Math.max(crop.y, 0), img.height - size);
  return { x, y, size };
}

/** 初めの範囲（真ん中の、短い辺いっぱいの正方形） */
export function initialCrop(img: ImageSize): IconCrop {
  const size = shortSide(img);
  return { x: (img.width - size) / 2, y: (img.height - size) / 2, size };
}

/** いまの拡大（1 = 短い辺いっぱい） */
export function zoomOf(crop: IconCrop, img: ImageSize): number {
  return shortSide(img) / crop.size;
}

/** 拡大を変える（at は寄せる中心。枠の中の位置を 0〜1 で、省けば真ん中）。寄せた点が枠の同じ位置に残るように範囲を動かす */
export function zoomCrop(crop: IconCrop, img: ImageSize, zoom: number, at: { x: number; y: number } = { x: 0.5, y: 0.5 }): IconCrop {
  const size = shortSide(img) / Math.min(ZOOM_RANGE.max, Math.max(ZOOM_RANGE.min, zoom));
  const px = crop.x + crop.size * at.x;
  const py = crop.y + crop.size * at.y;
  return clampCrop({ x: px - size * at.x, y: py - size * at.y, size }, img);
}

/** 枠の中でつかんで動かす（dx・dy は枠の上の px、stage は枠の一辺の px。画像を動かした向きと逆に範囲が動く） */
export function panCrop(crop: IconCrop, img: ImageSize, dx: number, dy: number, stage: number): IconCrop {
  const perPixel = crop.size / stage;
  return clampCrop({ x: crop.x - dx * perPixel, y: crop.y - dy * perPixel, size: crop.size }, img);
}

/** 枠に画像を描く位置と大きさ（枠の一辺 stage の px。範囲がちょうど枠いっぱいになる） */
export function stageLayout(crop: IconCrop, img: ImageSize, stage: number) {
  const scale = stage / crop.size;
  return { left: -crop.x * scale, top: -crop.y * scale, width: img.width * scale, height: img.height * scale };
}

/** 保存した範囲を、いまの元の画像に収め直す（なければ初めの範囲） */
export function restoredCrop(crop: IconCrop | null, img: ImageSize): IconCrop {
  return crop ? clampCrop(crop, img) : initialCrop(img);
}
