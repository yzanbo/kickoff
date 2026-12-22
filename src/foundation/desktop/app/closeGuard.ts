/** 守るウィンドウの形（BrowserWindow のうち使うもの） */
export interface GuardedWindow {
  on(event: "close", listener: (e: { preventDefault(): void }) => void): unknown;
  isDestroyed(): boolean;
  close(): void;
}

/**
 * ウィンドウの close を止めて ask に確かめ、閉じてよければ閉じ直す（ask が null の間は止めない）。
 * 確かめの不具合で閉じられなくしないよう、ask が失敗したら閉じる
 */
export function guardClose(win: GuardedWindow, ask: () => (() => Promise<boolean>) | null): void {
  let allowed = false;
  win.on("close", (e) => {
    const confirm = allowed ? null : ask();
    if (!confirm) return;
    e.preventDefault();
    void confirm()
      .catch(() => true)
      .then((ok) => {
        if (!ok || win.isDestroyed()) return;
        allowed = true;
        win.close();
      });
  });
}
