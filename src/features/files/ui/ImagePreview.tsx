import { useQuery } from "@/foundation/ui/query";
import { useObjectUrl } from "./useObjectUrl";
import { errorMessage } from "@shared/foundation/errors";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { ImageStage } from "@/foundation/ui/kit/imageViewer/ImageStage";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { filesApi } from "./api";
import { workdirInput } from "@/foundation/ui/api/workdir";

/**
 * 画像のファイルのプレビュー（ファイルの画面・右の欄・別ウィンドウの FileView。描くのは土台の ImageStage: 市松模様の上に元の大きさか縮めて、
 * 下に縦横の大きさとファイルの大きさ、押すと大きく見る）。中身はコアから読む（icns は中の PNG）。source を渡すと、それを SVG として出す
 * （SVG のコードを書きかけのとき。保存していない中身も見える）。version が変わるたびに読み直す（ほかで変わったとき）
 */
export function ImagePreview({ projectId, path, version, source }: { projectId: number; path: string; version: number; source?: string }) {
  const target = useWorkplace(projectId);
  const key = workplaceKey(target);
  const name = path.slice(path.lastIndexOf("/") + 1);

  // 読み直すのは、作業場所（key で表す）・ファイル・版・書きかけの中身が変わったときだけ。読み直している間も前の画像を出したまま（ちらつかせない）
  const blob = useQuery(
    ["fileImage", key, path, source ?? null],
    (signal) => (source !== undefined ? Promise.resolve(new Blob([source], { type: "image/svg+xml" })) : filesApi("GET /api/projects/:projectId/file/image", workdirInput(target, { path }), { signal }).then((r) => r.blob)),
    { deps: [version], keepPrevious: true },
  );
  const url = useObjectUrl(blob.data);

  if (blob.error) return <ErrorText message={errorMessage(blob.error)} className="diff-message" />;
  if (!url || !blob.data) return <p className="muted small diff-message">読み込み中…</p>;
  return <ImageStage src={url} name={name} bytes={blob.data.size} messageClassName="diff-message" />;
}
