import { useState } from "react";
import { createPortal } from "react-dom";
import type { IconCrop } from "@shared/projects/icon";
import type { Project } from "@shared/projects/types";
import { errorMessage } from "@shared/foundation/errors";
import { alert } from "@/foundation/ui/kit/ask";
import { projectIconsApi } from "@/features/projects/ui/api/projectIcons";
import { IconCropDialog } from "./IconCropDialog";
import { IconFileInput, useIconFilePicker } from "./IconFileInput";
import { isIconImageFile, loadSavedIcon, readIconSource, type IconSource } from "./iconImage";

/** 落とした・貼り付けたものの中の画像のファイル（なければ null） */
export function iconFileOf(data: DataTransfer | null): File | null {
  return Array.from(data?.files ?? []).find(isIconImageFile) ?? null;
}

/**
 * 画像のアイコンの操作（選ぶ・落とす・貼り付ける → 切り抜きのダイアログ、範囲を選び直す、外す）。
 * ダイアログと隠したファイルの欄は elements に入るので、呼ぶ部品が描く
 */
export function useIconImage(project: Project) {
  const [cropping, setCropping] = useState<{ source: IconSource; crop: IconCrop | null } | null>(null);
  const take = (file: File) => {
    if (!isIconImageFile(file)) return void alert("この画像は使えません", "PNG・JPEG・WebP・GIF・SVG の画像を選んでください。");
    readIconSource(file).then(
      (source) => setCropping({ source, crop: null }),
      (e: unknown) => alert("画像を読み込めませんでした", errorMessage(e)),
    );
  };
  const { inputRef, open } = useIconFilePicker();
  const recrop = () =>
    loadSavedIcon(project).then(setCropping, (e: unknown) => alert("保存した画像を読み込めませんでした", errorMessage(e)));
  const remove = () =>
    projectIconsApi("DELETE /api/projects/:projectId/icon-image", { params: { projectId: project.id } }).catch((e: unknown) =>
      alert("画像を外せませんでした", errorMessage(e)),
    );
  const elements = (
    <>
      <IconFileInput inputRef={inputRef} onFile={take} />
      {/* ダイアログは body に置く（編集のダイアログの中のフォームに、ダイアログのフォームを入れ子にしない） */}
      {cropping && createPortal(<IconCropDialog project={project} initial={cropping} onClose={() => setCropping(null)} />, document.body)}
    </>
  );
  return { take, pick: open, recrop, remove, elements };
}
