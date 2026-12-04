import { useRef, useState, type CSSProperties } from "react";
import type { IconCrop } from "@shared/projects/icon";
import type { Project } from "@shared/projects/types";
import { errorMessage } from "@shared/foundation/errors";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { alert } from "@/foundation/ui/kit/ask";
import { panCrop, stageLayout, zoomCrop, zoomOf, ZOOM_RANGE, restoredCrop } from "./iconCropModel";
import { readIconSource, saveIconImage, type IconSource } from "./iconImage";
import { IconFileInput, useIconFilePicker } from "./IconFileInput";

/** 枠の一辺（px） */
const STAGE = 240;

/** 範囲の見え方（枠・小さな見本で共通。範囲がちょうど箱いっぱいになるように画像を置く） */
function CropView({ source, crop, side, className }: { source: IconSource; crop: IconCrop; side: number; className: string }) {
  const at = stageLayout(crop, source.size, side);
  const style = { left: at.left, top: at.top, width: at.width, height: at.height } satisfies CSSProperties;
  return (
    <span className={className} style={{ width: side, height: side }}>
      <img src={source.url} alt="" draggable={false} style={style} />
    </span>
  );
}

/**
 * 画像のアイコンの範囲を選ぶダイアログ。枠の中をつかんで動かし、つまみ・ホイールで寄せる（ホイールはカーソルの位置へ寄せる）。
 * 右に 20px・16px の見え方を出す。保存すると 128px の PNG と元の画像と範囲を送る（取り消しは何も変えない）
 */
export function IconCropDialog({ project, initial, onClose }: { project: Project; initial: { source: IconSource; crop: IconCrop | null }; onClose: () => void }) {
  const [source, setSource] = useState(initial.source);
  const [crop, setCrop] = useState(() => restoredCrop(initial.crop, initial.source.size));
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const { inputRef, open } = useIconFilePicker();
  // 別の画像に替える（範囲は初めからに戻す）
  const replace = (file: File) =>
    void readIconSource(file).then(
      (next) => {
        setSource(next);
        setCrop(restoredCrop(null, next.size));
      },
      (e: unknown) => alert("画像を読み込めませんでした", errorMessage(e)),
    );

  const save = async () => {
    setBusy(true);
    try {
      await saveIconImage(project, source, crop);
      onClose();
    } catch (e) {
      setBusy(false);
      await alert("アイコンを保存できませんでした", errorMessage(e));
    }
  };

  return (
    <Dialog
      title="画像の範囲を選ぶ"
      className="icon-crop-dialog"
      size={440}
      closeOnBackdrop={false}
      focusSelf
      onClose={onClose}
      onSubmit={() => void save()}
      actions={
        <DialogActions submit={{ label: "保存", busyLabel: "保存しています…", busy }}>
          <button type="button" className="btn icon-crop-other" onClick={open}>
            別の画像を選ぶ…
          </button>
          <button type="button" className="btn" onClick={onClose}>
            取り消し
          </button>
        </DialogActions>
      }
    >
      <IconFileInput inputRef={inputRef} onFile={replace} />
      <div className="icon-crop-body">
        <div
          className="icon-crop-stage"
          style={{ width: STAGE, height: STAGE }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            const from = drag.current;
            if (!from) return;
            drag.current = { x: e.clientX, y: e.clientY };
            setCrop((c) => panCrop(c, source.size, e.clientX - from.x, e.clientY - from.y, STAGE));
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const at = { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
            setCrop((c) => zoomCrop(c, source.size, zoomOf(c, source.size) * Math.exp(-e.deltaY / 300), at));
          }}
        >
          <CropView source={source} crop={crop} side={STAGE} className="icon-crop-view" />
        </div>
        <div className="icon-crop-previews" aria-label="見え方">
          {[20, 16].map((side) => (
            <CropView key={side} source={source} crop={crop} side={side} className="icon-crop-preview" />
          ))}
        </div>
      </div>
      <label className="icon-crop-zoom">
        <span>拡大</span>
        <input
          type="range"
          min={ZOOM_RANGE.min}
          max={ZOOM_RANGE.max}
          step={0.01}
          value={zoomOf(crop, source.size)}
          onChange={(e) => setCrop((c) => zoomCrop(c, source.size, Number(e.target.value)))}
        />
      </label>
    </Dialog>
  );
}
