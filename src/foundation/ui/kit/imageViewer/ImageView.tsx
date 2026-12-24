import { Download, Expand, Shrink, ZoomIn, ZoomOut } from "lucide-react";
import type { ReactNode } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { imageKeys } from "@/foundation/ui/kit/keys";
import { downloadUrl } from "@/foundation/ui/lib/download";
import { behindModal } from "@/foundation/ui/lib/overlays";
import { copyImage } from "./imageFile";
import { useImageMenu } from "./useImageMenu";
import { useImageZoom } from "./useImageZoom";
import { ViewerHead } from "./ViewerHead";

/** 大きく見る画像 1 枚 */
export interface ViewerImage {
  src: string;
  name: string;
}

/**
 * 画像 1 枚を、拡大・縮小・ドラッグで動かしながら見る（見出しと画像の枠）。
 * 開き直す・前後の画像へ移るたびに作り直すので、そのたびに「画面に合わせる」に戻る。
 * キーは kit/keys の imageKeys（⌘+ / ⌘- / ⌘0（画面に合わせる））。見出しに画像のコピーと保存。画像の右クリックでも同じコピー・保存のメニュー（添付のサムネイルと同じ useImageMenu）。Esc は <dialog> に任せる
 */
export function ImageView({
  image,
  onClose,
  actions,
  nav,
}: {
  image: ViewerImage;
  onClose: () => void;
  actions?: ReactNode;
  /** 前後の画像へ移る操作と、何枚目か（何枚もあるとき） */
  nav?: ReactNode;
}) {
  const { stageRef: zoomStageRef, ...zoom } = useImageZoom();
  const menu = useImageMenu();

  useWindowEvent(
    "keydown",
    (e) => {
      // 上に ⌘K などを重ねている間は、そちらのキー
      if (behindModal(zoomStageRef.current)) return;
      if (matchKeyOf(e, imageKeys.zoomIn)) zoom.zoomIn();
      else if (matchKeyOf(e, imageKeys.zoomOut)) zoom.zoomOut();
      else if (matchKeyOf(e, imageKeys.fit)) zoom.fit();
      else return;
      // アプリ全体の拡大・縮小やほかのショートカットに渡さない
      e.preventDefault();
      e.stopPropagation();
    },
    true,
    true,
  );

  return (
    <>
      <ViewerHead name={image.name} onClose={onClose}>
        {nav}
        <span className="image-viewer-tools">
          <IconButton icon={ZoomOut} label="縮小" command={imageKeys.zoomOut} iconSize={16} onClick={zoom.zoomOut} />
          <span className="image-viewer-zoom" aria-live="polite" aria-label={`倍率 ${zoom.percent}%`}>
            {zoom.percent}%
          </span>
          <IconButton icon={ZoomIn} label="拡大" command={imageKeys.zoomIn} iconSize={16} onClick={zoom.zoomIn} />
          <IconButton
            icon={zoom.fitted ? Expand : Shrink}
            label={zoom.fitted ? "100%（実寸）で表示" : "画面に合わせる"}
            title={zoom.fitted ? "100%（実寸）で表示（ダブルクリックでも）" : "画面に合わせる（ダブルクリックでも）"}
            // 画面に合わせるキーは合わせるだけ（実寸には戻さない）なので、画面に合わせる向きのときだけ添える
            command={zoom.fitted ? null : imageKeys.fit}
            iconSize={16}
            onClick={zoom.toggleActual}
          />
        </span>
        <span className="image-viewer-tools">
          <CopyButton copy={() => copyImage(image.src)} label="画像をコピー" iconSize={16} />
          <IconButton icon={Download} label="画像を保存" title="画像を保存（ダウンロード）" iconSize={16} onClick={() => downloadUrl(image.src, image.name)} />
        </span>
        {actions}
      </ViewerHead>
      <div
        ref={zoomStageRef}
        className={cx("image-viewer-stage", zoom.pannable && "pannable", zoom.dragging && "dragging")}
        {...zoom.stageProps}
        // 画像の外を押すと閉じる（ドラッグで動かしたあとは閉じない）
        onClick={(e) => e.target === e.currentTarget && !zoom.justDragged() && onClose()}
      >
        <img src={image.src} alt={image.name} {...zoom.imageProps} onContextMenu={(e) => menu.open(e, image)} />
      </div>
      {menu.element}
    </>
  );
}
