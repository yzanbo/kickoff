import { DRAWIO_FRAME_MESSAGES } from "@shared/foundation/drawioFrame";
import { useRenderFrame, type RenderFramePayload } from "@/foundation/ui/hooks/useRenderFrame";
import { drawioImageRefs, drawioImageUrls } from "./drawioImages";

/**
 * 描く部品のスクリプト（文字。読む順）。図を開いたときに初めて読み込む（Vite が文字として別のファイルに分ける）。
 * 全図形の束は部品の図形の読み込みを差し替えるので、部品のあとに読む
 */
const loadScripts = () => Promise.all([import("./vendor/viewer-static.min.js?raw"), import("./vendor/stencils.min.js?raw")]).then((ms) => ms.map((m) => m.default));

/** 画像の図形の束（img/lib の下のパス → SVG の文字か PNG の base64）。図が画像の図形を使うときだけ読む */
const loadImages = () => import("./vendor/images.json?raw").then((m) => JSON.parse(m.default) as Record<string, string>);

/** 部品と、図が使う画像の図形を同時に読む */
async function loadPayload(xml: string, dark: boolean): Promise<RenderFramePayload> {
  const scripts = loadScripts();
  // 画像を探している間に失敗しても、未処理の失敗にしない
  scripts.catch(() => undefined);
  const refs = await drawioImageRefs(xml);
  const images = refs.length > 0 ? drawioImageUrls(refs, await loadImages()) : {};
  return { fields: { xml, dark, images, scripts: await scripts } };
}

/** draw.io の図を閉じた枠（コアの /drawio-frame）で描く様子と、枠に付ける props（描き方は土台の useRenderFrame。図・色が変わったら呼ぶ側が key で作り直す） */
export function useDrawioFrame(xml: string, dark: boolean) {
  return useRenderFrame(DRAWIO_FRAME_MESSAGES, () => loadPayload(xml, dark));
}
