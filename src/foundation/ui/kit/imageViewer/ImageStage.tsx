import "./ImageStage.css";
import { useState } from "react";
import { formatBytes } from "@shared/foundation/text/bytes";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { ImageViewer } from "./ImageViewer";

/**
 * 画像 1 枚を欄いっぱいの台に出す（VS Code の画像のプレビューと同じく、透明な所が分かる市松模様の上に、入るなら元の大きさ、入らなければ縮めて真ん中に）。
 * 下に縦横の大きさと、bytes を渡せばファイルの大きさ。押すと大きく見る（ImageViewer。拡大・縮小・コピー・保存）。
 * 画像として描けなかったら、その src の間だけ失敗の文を出す（messageClassName は呼ぶ側の欄の余白）。src が変われば（読み直した）描き直す
 */
export function ImageStage({ src, name, bytes, messageClassName }: { src: string; name: string; bytes?: number; messageClassName?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number }>();
  const [viewing, setViewing] = useState(false);
  if (broken === src) return <ErrorText message="この画像は表示できません（形式が壊れているか、対応していない形です）" className={messageClassName} />;
  const meta = [dims && `${dims.width} × ${dims.height}`, bytes !== undefined && formatBytes(bytes)].filter(Boolean).join("・");
  return (
    <div className="image-stage">
      <div className="image-stage-view">
        <button type="button" className="image-stage-frame" data-tip="大きく表示" onClick={() => setViewing(true)}>
          <img src={src} alt={name} onLoad={(e) => setDims({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => setBroken(src)} />
        </button>
      </div>
      {meta && <p className="image-stage-meta muted small">{meta}</p>}
      {viewing && <ImageViewer src={src} name={name} onClose={() => setViewing(false)} />}
    </div>
  );
}
