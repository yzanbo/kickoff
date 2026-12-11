import { ExternalLink, Eye, FolderOpen } from "lucide-react";
import { canOpenExternal, canQuickLook, openExternal } from "@/foundation/ui/external/native";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { reportFailure } from "@/foundation/ui/kit/ask";

/** Finder で表示（見出しのボタンと、狭いときの「…」のメニューで同じ） */
export const reveal = (file: string) => void openExternal({ kind: "reveal", path: file }).catch(reportFailure("Finder で表示できませんでした"));
/** 既定のアプリで開く */
export const openInApp = (file: string) => void openExternal({ kind: "path", path: file }).catch(reportFailure("既定のアプリで開けませんでした"));
/** クイックルックのパネルで見る（いま見ているウィンドウの上に出る） */
export const quickLook = (file: string) => void openExternal({ kind: "quickLook", path: file }).catch(reportFailure("クイックルックで見られませんでした"));

/**
 * 開いたファイルの見出しの「クイックルックで見る」（quickLook のとき。macOS だけ）「Finder で表示」「既定のアプリで開く」（file はファイルの絶対パス。Mac のアプリのときだけ。ブラウザで開いた画面では開けない）。
 * 中で直せない種類は、既定のアプリで直してもらう（保存されたら外の変更の知らせで表示を読み直す）。
 * アイコンは、すぐ右の「別ウィンドウで開く」（AppWindow）と見分けられるよう外へ開く形にする
 */
export function NoteOutsideButtons({ file, quickLook: withQuickLook = false }: { file: string; quickLook?: boolean }) {
  if (!canOpenExternal()) return null;
  return (
    <>
      {withQuickLook && canQuickLook() && <IconButton icon={Eye} label="クイックルックで見る" title="クイックルックで見る（ここの表示が崩れているときも）" onClick={() => quickLook(file)} />}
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

/** 案内の「既定のアプリで開く」（Mac のアプリのときだけ。size="sm" は知らせの中の小さいボタン） */
export function NoteOpenInAppButton({ file, size }: { file: string; size?: "sm" }) {
  if (!canOpenExternal()) return null;
  return (
    <button type="button" className="btn" data-size={size} onClick={() => openInApp(file)}>
      <ExternalLink size={14} aria-hidden /> 既定のアプリで開く
    </button>
  );
}

/** 中に出さない種類の案内（EmptyState）のボタン: 「クイックルックで見る」（macOS だけ）・「既定のアプリで開く」・「Finder で表示」（Mac のアプリのときだけ） */
export function NoteHandOffButtons({ file }: { file: string }) {
  if (!canOpenExternal()) return null;
  return (
    <>
      {canQuickLook() && (
        <button type="button" className="btn primary" onClick={() => quickLook(file)}>
          <Eye size={14} aria-hidden /> クイックルックで見る
        </button>
      )}
      <NoteOpenInAppButton file={file} />
      <NoteRevealButton file={file} />
    </>
  );
}
