import { useRef, type RefObject } from "react";
import { ICON_IMAGE_TYPES } from "@shared/projects/icon";

/** 画像を選ぶ（隠したファイルの欄 IconFileInput に inputRef を渡し、open で開く） */
export function useIconFilePicker() {
  const inputRef = useRef<HTMLInputElement>(null);
  return { inputRef, open: () => inputRef.current?.click() };
}

/** 画像を選ぶ隠した欄（同じファイルを選び直しても届くよう、選んだら空に戻す） */
export function IconFileInput({ inputRef, onFile }: { inputRef: RefObject<HTMLInputElement | null>; onFile: (file: File) => void }) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept={ICON_IMAGE_TYPES.join(",")}
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }}
    />
  );
}
