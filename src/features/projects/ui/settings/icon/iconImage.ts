import { ICON_IMAGE_SIZE, ICON_IMAGE_TYPES, ICON_SOURCE_MAX_SIDE, type IconCrop } from "@shared/projects/icon";
import type { Project } from "@shared/projects/types";
import { projectIconsApi } from "@/features/projects/ui/api/projectIcons";
import { fitSide, type ImageSize } from "./iconCropModel";

/** 切り抜きのダイアログが扱う元の画像（長い辺を上限に縮めて描き直したもの。枠に出す URL と、保存に送る WebP の元） */
export interface IconSource {
  canvas: HTMLCanvasElement;
  size: ImageSize;
  /** 枠に出す URL（data URL。blob の URL にしないのは、放す時を部品の外し方（開発の StrictMode の付け直しなど）に預けないため） */
  url: string;
  /** 保存してある元の画像（範囲を選び直すときは描き直さずに送り返す。WebP を書き出し直すたびに粗くならないように） */
  saved: Blob | null;
}

/** 受ける画像か（ファイルの種類で見る。形が違えば読むときにも断る） */
export const isIconImageFile = (file: Blob): boolean => (ICON_IMAGE_TYPES as readonly string[]).includes(file.type);

/** 大きさの分からない SVG を描くときの長い辺（px。元の画像の上限と同じにして、寄せても粗くしない） */
const SVG_SIDE = ICON_SOURCE_MAX_SIDE;

/** 画像を読む（SVG も読めるよう img で読む。SVG の中のスクリプト・外の読み込みは img では動かない） */
function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  return new Promise<HTMLImageElement>((resolve, reject) => {
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("画像を読み込めませんでした"));
    img.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

function canvasOf(size: ImageSize): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画像を描けませんでした");
  ctx.imageSmoothingQuality = "high";
  return [canvas, ctx];
}

function blobOf(canvas: HTMLCanvasElement, type: "image/png" | "image/webp"): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("画像を書き出せませんでした"))), type, 0.9));
}

/**
 * 画像を元の画像にする（長い辺を上限まで縮める。SVG は上限まで広げて描く。GIF は最初のこま）。
 * 描き直すので、SVG の仕掛けや GIF の動きはここで消え、コアには平らな画像だけが届く
 */
export async function readIconSource(blob: Blob, saved: Blob | null = null): Promise<IconSource> {
  const img = await loadImage(blob);
  const natural = { width: img.naturalWidth, height: img.naturalHeight };
  const svg = blob.type === "image/svg+xml";
  // 大きさを持たない SVG は正方形として描く
  const base = natural.width > 0 && natural.height > 0 ? natural : { width: SVG_SIDE, height: SVG_SIDE };
  const scale = svg ? SVG_SIDE / Math.max(base.width, base.height) : 1;
  const size = fitSide({ width: base.width * scale, height: base.height * scale }, ICON_SOURCE_MAX_SIDE);
  const [canvas, ctx] = canvasOf(size);
  ctx.drawImage(img, 0, 0, size.width, size.height);
  return { canvas, size, url: canvas.toDataURL("image/png"), saved };
}

/** 範囲を一辺 ICON_IMAGE_SIZE の PNG に描く */
function renderIcon(source: IconSource, crop: IconCrop): Promise<Blob> {
  const [canvas, ctx] = canvasOf({ width: ICON_IMAGE_SIZE, height: ICON_IMAGE_SIZE });
  ctx.drawImage(source.canvas, crop.x, crop.y, crop.size, crop.size, 0, 0, ICON_IMAGE_SIZE, ICON_IMAGE_SIZE);
  return blobOf(canvas, "image/png");
}

/** 切り抜いた印と元の画像と範囲を保存する（アイコンは画像になる。一覧は知らせで直る） */
export async function saveIconImage(project: Project, source: IconSource, crop: IconCrop): Promise<void> {
  const [image, original] = await Promise.all([renderIcon(source, crop), source.saved ?? blobOf(source.canvas, "image/webp")]);
  await projectIconsApi("PUT /api/projects/:projectId/icon-image", {
    params: { projectId: project.id },
    body: { image, source: original, crop: JSON.stringify(crop) },
  });
}

/** 保存した元の画像と範囲を読む（範囲を選び直すとき） */
export async function loadSavedIcon(project: Project): Promise<{ source: IconSource; crop: IconCrop }> {
  const info = await projectIconsApi("GET /api/projects/:projectId/icon", { params: { projectId: project.id } });
  const { blob } = await projectIconsApi("GET /api/projects/:projectId/icon-source", { params: { projectId: project.id }, query: { v: info.image_at } });
  return { source: await readIconSource(blob, blob), crop: info.crop };
}
