// draw.io の図が使う画像の図形（draw.io の img/lib の下の SVG・PNG。Azure・IBM・SAP などのアイコン）を拾い、枠に渡す data: の URL にする。
// 部品は既定で draw.io のサイトから読むが、閉じた枠は外へ通信できないので、同梱の束（vendor/images.json）から図に要る分だけを渡す

/** 図の文字の中の画像の図形のパス（style の image=…。名前に空白・括弧・カンマを含むものがある。拡張子で終わりを決める） */
const IMAGE_REF = /img\/lib\/[^;"'<>&\n]+?\.(?:svg|png)/g;

/** ページ（<diagram>）の中身。縮めた形（base64 の deflate）と、そのままの <mxGraphModel> がある */
const DIAGRAM = /<diagram\b[^>]*>([\s\S]*?)<\/diagram>/g;

/** 縮めたページを伸ばす（base64 → deflate を伸ばす → URL の符号を戻す。draw.io の保存の形）。読めなければ null */
async function inflatePage(text: string): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return decodeURIComponent(await new Response(stream).text());
  } catch {
    return null;
  }
}

/** 図が使う画像の図形のパス（img/lib/… の形。先頭の「/」は外す。重なりなし・見つけた順） */
export async function drawioImageRefs(xml: string): Promise<string[]> {
  const texts = [xml];
  for (const [, body] of xml.matchAll(DIAGRAM)) {
    const content = body.trim();
    if (content !== "" && !content.startsWith("<")) {
      const inflated = await inflatePage(content);
      if (inflated !== null) texts.push(inflated);
    }
  }
  return [...new Set(texts.flatMap((text) => [...text.matchAll(IMAGE_REF)].map((m) => m[0])))];
}

/** base64 にする（SVG の文字は UTF-8 にしてから） */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * 束（img/lib の下のパス → SVG は文字・PNG は base64）から、図が使うものだけを data: の URL にする（キーは img/lib/… のまま。束にないものは入れない）。
 * 名前を URL の符号で書いた図（%20 など）も引けるよう、符号を戻した名前でも探す
 */
export function drawioImageUrls(refs: readonly string[], bundle: Readonly<Record<string, string>>): Record<string, string> {
  const urls: Record<string, string> = {};
  for (const ref of refs) {
    const rel = ref.slice("img/lib/".length);
    let key = rel;
    if (!Object.hasOwn(bundle, key)) {
      try {
        key = decodeURIComponent(rel);
      } catch {
        continue;
      }
    }
    if (!Object.hasOwn(bundle, key)) continue;
    const data = bundle[key];
    urls[ref] = key.toLowerCase().endsWith(".svg") ? `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(data))}` : `data:image/png;base64,${data}`;
  }
  return urls;
}
