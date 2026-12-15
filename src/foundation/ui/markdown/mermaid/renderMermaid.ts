import type { AppliedTheme } from "@/foundation/ui/theme/appliedTheme";
import { repairMermaid } from "@shared/foundation/mermaidRepair";
import { mermaidReadsOutside } from "@shared/foundation/mermaidResources";
import { createLruMap } from "@/foundation/ui/lib/lruMap";
import { fixLabelContrast } from "./fixLabelContrast";
import { diagramBackground, mermaidConfig } from "./mermaidConfig";
import { mermaidRenderKey } from "./mermaidDiagramModel";
import { renderInMermaidFrame } from "./mermaidFrame";
import { sanitizeMermaidSvg } from "./sanitizeSvg";

/**
 * 描いた図（SVG）を覚えておく数と SVG の字数の合計（同じ図を開き直したとき・タブを切り替えたとき・流れの仮想スクロールで行を外して戻したときに、描き直さない。
 * よく見る図ほど残す。1 件の SVG は数十〜数百 KB で、組み立ては画面のスレッドで数十〜数百 ms かかる）
 */
const CACHE_LIMIT = 200;
const CACHE_CHARS = 20_000_000;

/** 描いた図の高さ（図のソースごと。次に同じ図を描くまでの枠の高さにする。数だけ覚える） */
const heights = createLruMap<string, number>(500);

/** 描く前の枠の高さの見積もり（測った高さがなければ。枠の最小 96px に、1 行 ≒ 1 つの節として 22px ずつ。上限 600px） */
export function mermaidEstimate(code: string): number {
  const lines = code.split("\n").filter((line) => line.trim() !== "").length;
  return Math.min(600, 96 + 22 * lines);
}

/** 描く前の枠の高さ（前に描いたときの高さ、なければ見積もり） */
export const mermaidBoxHeight = (code: string): number => heights.peek(code) ?? mermaidEstimate(code);

/** 描いた図の高さを覚える */
export const rememberMermaidHeight = (code: string, height: number) => {
  if (height > 0) heights.set(code, height);
};

export interface MermaidRenderer {
  cached(code: string, theme: AppliedTheme): string | undefined;
  render(code: string, theme: AppliedTheme): Promise<string>;
}

/**
 * Mermaid の図を 1 つずつ順に描き、キャッシュと進行中の描画を管理する。
 * 進行中の同じ (code, theme) は 1 回だけ描いて Promise を共有する（Activity の往復や同じ図の重複描画で枠に二重送信しないため）
 */
export function createMermaidRenderer(draw: (code: string, theme: AppliedTheme) => Promise<string>): MermaidRenderer {
  const cache = createLruMap<string, string>(CACHE_LIMIT, { maxWeight: CACHE_CHARS, weigh: (svg) => svg.length });
  // 枠の中の Mermaid の設定（配色）は 1 つなので、1 つずつ順に描く
  let queue: Promise<unknown> = Promise.resolve();
  const inFlight = new Map<string, Promise<string>>();

  return {
    cached(code, theme) {
      return cache.get(mermaidRenderKey(code, theme));
    },
    render(code, theme) {
      const key = mermaidRenderKey(code, theme);
      const hit = cache.get(key);
      if (hit !== undefined) return Promise.resolve(hit);
      const running = inFlight.get(key);
      if (running) return running;
      // 描く途中で外の画像・CSS を読みに行く図は、枠にも渡さない（守りの重ね。枠の中でも読めないが、読めない画像を待って時間切れになる図を早く断る。
      // 描けなかった図としてソースのまま出る。@shared/foundation/mermaidResources.ts）
      if (mermaidReadsOutside(code)) return Promise.reject(new Error("外の画像・CSS を読む図は描きません"));
      const task = queue.then(async () => {
        try {
          const svg = await draw(code, theme);
          // 上限を超えたら、いちばん長く使っていないものから捨てる
          cache.set(key, svg);
          return svg;
        } finally {
          inFlight.delete(key);
        }
      });
      inFlight.set(key, task);
      queue = task.catch(() => undefined);
      return task;
    },
  };
}

async function drawMermaid(code: string, theme: AppliedTheme): Promise<string> {
  const config = mermaidConfig(theme);
  // 書き方の誤りで描けなければ、文字を引用符で囲んだ文で 1 回だけ描き直す（@shared/foundation/mermaidRepair.ts。直せなければ元の誤りのまま）
  const rendered = await renderInMermaidFrame(code, config).catch((error: unknown) => {
    const repaired = repairMermaid(code);
    if (repaired === code || mermaidReadsOutside(repaired)) throw error;
    return renderInMermaidFrame(repaired, config).catch(() => {
      throw error;
    });
  });
  // 枠から戻った SVG を信じず、文書に入れる前に、リンクと外を指す画像・CSS を外す（sanitizeSvg.ts・@shared/foundation/mermaidSvg.ts。下の fixLabelContrast は文書に入れて測る）。覚えるのも整えたもの
  const safe = sanitizeMermaidSvg(rendered);
  // 図を書く側が指定した塗り・文字色と、テーマの色が重なって、文字が読めなくならないようにする
  return fixLabelContrast(safe, diagramBackground());
}

const shared = createMermaidRenderer(drawMermaid);

/** 描いたことのある図（なければ undefined）。最初の描画から、そのまま出すのに使う */
export function cachedMermaid(code: string, theme: AppliedTheme): string | undefined {
  return shared.cached(code, theme);
}

/**
 * Mermaid の図を SVG にする。描けないとき（書き方の誤り・大きすぎる図・時間内に終わらない図）は失敗する。
 * 描くのは画面の文書の外の閉じた枠の中（mermaidFrame.ts。描く途中で外を読みに行けず、画面の要素も読めない）
 */
export function renderMermaid(code: string, theme: AppliedTheme): Promise<string> {
  return shared.render(code, theme);
}
