// 画面に開かせたいもの（メニューバー・アプリのメニューから選んだ行き先）を、画面が受け取るまでメインが持つ（Electron に依らない）。
// ウィンドウを作り直したばかりの画面は知らせを受け損ねるので、画面は読み込んだときと知らせのたびに take で引く（引いたら消える）

export interface OpenRequestDeps {
  /** ウィンドウを前に出す（なければ作る）。ウィンドウがもうあれば true（window.ts の showMainWindow。読み込み中でも、読み込んだ画面が take で引く） */
  show(): boolean;
  /** 画面に「引きに来て」と知らせる（作ったばかりのウィンドウには送らない。届く前に画面がないため） */
  notify(): void;
}

export interface OpenRequest<T> {
  /** 行き先を覚えてウィンドウを出し、ウィンドウがもうあれば画面に知らせる（まだ引かれていない前の行き先は、新しいもので置き換える） */
  request(target: T): void;
  /** まだ受け取られていない行き先を渡して消す（なければ null） */
  take(): T | null;
}

export function createOpenRequest<T>(deps: OpenRequestDeps): OpenRequest<T> {
  let pending: T | null = null;
  return {
    request(target) {
      pending = target;
      if (deps.show()) deps.notify();
    },
    take() {
      const target = pending;
      pending = null;
      return target;
    },
  };
}
