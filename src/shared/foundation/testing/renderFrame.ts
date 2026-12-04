// 1 回だけ描く閉じた枠のページの中のスクリプト（renderFrameScript で作ったもの）を、偽のウィンドウ・文書の上で動かすテストの補助
import vm from "node:vm";

/** 偽のウィンドウに足す・置き換える値（部品が window に置く名前など）と、偽の文書に足す値 */
export interface RenderFrameRunOptions {
  globals?: Record<string, unknown>;
  document?: Record<string, unknown>;
}

/**
 * 枠の中のスクリプトを動かす。parent から送った体の postMessage（send）と、中から parent へ送った知らせ（posts。枠の中の値は比べられるよう JSON で写す）、
 * 読み込ませた部品の script 要素（scripts。onload を呼ぶと読み終えた体になる）と Blob の中身（blobs）・地の色の設定（styles）を受ける
 */
export function runRenderFrame(script: string, options: RenderFrameRunOptions = {}) {
  const posts: unknown[] = [];
  const parent = { postMessage: (data: unknown) => void posts.push(JSON.parse(JSON.stringify(data))) };
  let listener: ((e: { source: unknown; data: unknown }) => void) | undefined;
  const scripts: { src: string; onload?: () => void }[] = [];
  const blobs: unknown[] = [];
  const styles: [string, string][] = [];
  const appended: unknown[] = [];
  const root = { clientWidth: 800, querySelector: () => null, append: (el: unknown) => void appended.push(el) };
  const context: Record<string, unknown> = {
    parent,
    addEventListener: (type: string, fn: typeof listener) => type === "message" && (listener = fn),
    Blob: class {
      constructor(parts: unknown[]) {
        blobs.push(JSON.parse(JSON.stringify(parts)));
      }
    },
    URL: { createObjectURL: () => "blob:null/1", revokeObjectURL: () => undefined },
    ResizeObserver: class {
      observe() {}
    },
    CSS: { supports: (_p: string, v: string) => v.startsWith("#") },
    document: {
      getElementById: () => root,
      createElement: () => ({ src: "" }),
      head: { append: (s: { src: string; onload?: () => void }) => scripts.push(s) },
      documentElement: { style: { setProperty: (name: string, value: string) => void styles.push([name, value]) } },
      ...options.document,
    },
    ...options.globals,
  };
  context.window = context;
  vm.runInNewContext(script, context);
  const send = (data: unknown, source: unknown = parent) => listener?.({ source, data });
  // 枠の中の値（instanceof は枠の realm の物で確かめるため）
  const inFrame = <T>(code: string) => vm.runInContext(code, context) as T;
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  return { posts, scripts, blobs, styles, root, appended, send, inFrame, tick };
}
