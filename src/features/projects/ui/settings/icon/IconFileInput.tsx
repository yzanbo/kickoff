import { useRef } from "react";
import { ICON_IMAGE_TYPES } from "@shared/projects/icon";

/** 画像を選ぶ（隠したファイルの欄を押して開く。選んだファイルを onFile に渡す） */
export function useIconFilePicker(onFile: (file: File) => void) {
  const ref = useRef<HTMLInputElement>(null);
  return { ref, onFile, open: () => ref.current?.click() };
}

/** 画像を選ぶ隠した欄（useIconFilePicker の open で開く。同じファイルを選び直しても届くよう、選んだら空に戻す） */
export function IconFileInput({ picker }: { picker: ReturnType<typeof useIconFilePicker> }) {
  return (
    <input
      ref={picker.ref}
      type="file"
      accept={ICON_IMAGE_TYPES.join(",")}
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) picker.onFile(file);
      }}
    />
  );
}
