import { ImageStage } from "@/foundation/ui/kit/imageViewer/ImageStage";

/**
 * 画像のファイル（ファイルの画面の画像のプレビューと同じ土台の ImageStage: 市松模様の上に元の大きさか縮めて、押すと拡大・縮小して見る）。
 * src はコアがそのまま流すファイル（SVG も <img> で出すので、中のスクリプトは動かない）
 */
export default function NoteImageView({ url, name }: { url: string; name: string }) {
  return <ImageStage src={url} name={name} messageClassName="note-message" />;
}
