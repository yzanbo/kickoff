// 画面のテスト（ui）の ResizeObserver の偽物（jsdom にはない）。画面の側は、1 つ作った ResizeObserver をファイルをまたいで使い回す（observeSize）ので、
// テストごとに差し替えず、同じクラスを置いたままにする（差し替えると、先に作られたほうへ知らせが届かない）
const live = new Set<FakeResizeObserver>();

class FakeResizeObserver implements ResizeObserver {
  readonly watching = new Set<Element>();
  constructor(readonly tell: ResizeObserverCallback) {}
  observe(el: Element) {
    this.watching.add(el);
    live.add(this);
  }
  unobserve(el: Element) {
    this.watching.delete(el);
  }
  disconnect() {
    this.watching.clear();
    live.delete(this);
  }
}

// 偽物を置く（vitest.setup.ui.ts が呼ぶ）
export function installResizeObserver() {
  globalThis.ResizeObserver = FakeResizeObserver; // test-rules-ignore: 使い回される 1 つに合わせ、テストをまたいで置いたままにする
}

// 要素の大きさが変わったことにして、見ている相手へ知らせる（React の描き直しを待つなら run の中で呼ぶ）
export function resizeTo(el: Element, width: number, height: number) {
  const entry = { target: el, borderBoxSize: [{ inlineSize: width, blockSize: height }], contentRect: { width, height } } as unknown as ResizeObserverEntry;
  for (const o of [...live]) if (o.watching.has(el)) o.tell([entry], o);
}
