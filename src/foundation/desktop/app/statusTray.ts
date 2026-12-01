// メニューバーのアイコン（Tray）の口（Mac）: 作る・絵と文字とツールチップを当てる・押されたら渡されたメニューを開く。
// 何を描き、メニューに何を並べるかは機能（notifications の desktop）が決めて渡す（土台は機能の言葉を持たない）
import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from "electron";

/** 当てる見た目 */
export interface StatusTrayLook {
  /** 絵（1 画素 4 バイトの B・G・R・A、アルファを掛けた値。width・height は画素の数） */
  bitmap: { width: number; height: number; scaleFactor: number; bgra: Uint8Array };
  /** テンプレート画像にするか（色を使わないとき。macOS がメニューバーの明るさに合わせて塗る） */
  template: boolean;
  /** アイコンの右の文字（ANSI の色を読む。空ならアイコンだけ） */
  title: string;
  tooltip: string;
}

export interface StatusTray {
  show(look: StatusTrayLook): void;
  destroy(): void;
}

/**
 * メニューバーのアイコンを作る（Mac だけ。ほかの OS・準備の前は何もしない口を返す）。
 * メニューは押すたびに menu() で作り直す（setContextMenu で固定すると、開いたときの数・設定とずれるため）
 */
export function createStatusTray(menu: () => MenuItemConstructorOptions[]): StatusTray {
  if (process.platform !== "darwin" || !app.isReady()) return { show: () => {}, destroy: () => {} };
  const tray = new Tray(nativeImage.createEmpty());
  const open = () => tray.popUpContextMenu(Menu.buildFromTemplate(menu()));
  tray.on("click", open);
  tray.on("right-click", open);
  /** 前に当てた文字（同じなら当て直さない。当てるたびにメニューバーが幅を測り直すため） */
  let lastTitle: string | null = null;
  return {
    show(look) {
      if (tray.isDestroyed()) return;
      const { width, height, scaleFactor, bgra } = look.bitmap;
      const image = nativeImage.createFromBitmap(Buffer.from(bgra.buffer, bgra.byteOffset, bgra.byteLength), { width, height, scaleFactor });
      image.setTemplateImage(look.template);
      tray.setImage(image);
      if (look.title !== lastTitle) {
        lastTitle = look.title;
        // 数が変わっても幅が揺れないよう、数字は等幅にする
        tray.setTitle(look.title, { fontType: "monospacedDigit" });
      }
      tray.setToolTip(look.tooltip);
    },
    destroy() {
      if (!tray.isDestroyed()) tray.destroy();
    },
  };
}
