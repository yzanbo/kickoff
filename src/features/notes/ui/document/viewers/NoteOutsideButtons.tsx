import { ExternalLink, FolderOpen } from "lucide-react";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { reportFailure } from "@/foundation/ui/kit/ask";

const reveal = (file: string) => void openExternal({ kind: "reveal", path: file }).catch(reportFailure("Finder で表示できませんでした"));
const openInApp = (file: string) => void openExternal({ kind: "path", path: file }).catch(reportFailure("既定のアプリで開けませんでした"));

/**
 * 開いたファイルの見出しの「Finder で表示」「既定のアプリで開く」（file はファイルの絶対パス。Mac のアプリのときだけ。ブラウザで開いた画面では開けない）。
 * 中で直せない種類は、既定のアプリで直してもらう（保存されたら外の変更の知らせで表示を読み直す）。
 * アイコンは、すぐ右の「別ウィンドウで開く」（AppWindow）と見分けられるよう外へ開く形にする
 */
export function NoteOutsideButtons({ file }: { file: string }) {
  if (!canOpenExternal()) return null;
  return (
    <>
      <IconButton icon={FolderOpen} label="Finder で表示" onClick={() => reveal(file)} />
      <IconButton icon={ExternalLink} label="既定のアプリで開く" title="既定のアプリで開く（直すときはそちらで。保存すると、ここの表示も読み直します）" onClick={() => openInApp(file)} />
    </>
  );
}

/** 表示できないファイルの案内（EmptyState）の「Finder で表示」（Mac のアプリのときだけ） */
export function NoteRevealButton({ file }: { file: string }) {
  if (!canOpenExternal()) return null;
  return (
    <button type="button" className="btn" onClick={() => reveal(file)}>
      <FolderOpen size={14} aria-hidden /> Finder で表示
    </button>
  );
}
