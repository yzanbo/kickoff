import { useEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent } from "react";
import { uploadsApi } from "@/features/attachments/ui";
import { chatTitle, useKeepAliveHold } from "@/features/chat/ui";
import { memoryDraft, type ComposerDraft } from "./composerDraft";
import { draftFiles, hasUploading, uploadedOf } from "./draftFiles";
import { createFilePreviews } from "./filePreviews";

/**
 * チャット欄の添付（📎・ドラッグ＆ドロップ・貼り付け。選んだ時点でアップロードしておき、送信を待たせない）。
 * 並びは残す先ごとの店 draftFiles が持つので、入力欄を作り直しても（プロジェクトを移って戻ったなど）・書きかけを別の残す先へ移しても、途中のものごと残る（外す・送るまで消さない）
 */
export function useDraftFiles(draft?: ComposerDraft) {
  const [ownDraft] = useState(() => memoryDraft());
  const store = draftFiles(draft ?? ownDraft);
  const files = useSyncExternalStore(store.subscribe, store.list);
  const [dragging, setDragging] = useState(false);

  // アップロードの途中は、タブを裏に回しても会話の欄を止めない（終わった添付を入力欄に入れるまで）
  const uploading = hasUploading(files);
  const hold = useKeepAliveHold("upload");
  useEffect(() => hold(uploading), [uploading, hold]);

  // 画像のプレビューの URL は描いている間だけ持つ（入力欄が外れた・裏のタブに隠れたら解放し、表に戻ったら選んだファイルから作り直す）
  const [previews, setPreviews] = useState(() => createFilePreviews());
  const released = useRef(false);
  useEffect(() => {
    if (released.current) {
      released.current = false;
      setPreviews(createFilePreviews());
    }
    return () => {
      if (previews.releaseAll() > 0) released.current = true;
    };
  }, [previews]);

  function addFiles(list: FileList | File[]) {
    for (const file of Array.from(list)) store.add(file, () => uploadsApi.upload(file));
  }

  /** 別のチャットを参照する: そのやり取りを添付する（コアが記録を Markdown のファイルにして返す。チップはファイルと同じに出す） */
  function addChat(chat: { id: number; title: string | null }) {
    store.add(new File([], `チャット履歴-${chatTitle(chat.title)}.md`, { type: "text/markdown" }), () => uploadsApi.chatTranscript(chat.id));
  }

  function removeFile(key: string) {
    previews.drop(key);
    store.remove(key);
  }

  /** 送ったあと: すべて外す */
  function clear() {
    previews.releaseAll();
    store.clear();
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = Array.from(e.clipboardData.files);
    if (pasted.length > 0) {
      e.preventDefault();
      addFiles(pasted);
    }
  }

  /** チャット欄の枠に付けるドラッグ＆ドロップのドロップ先 */
  const dropProps = {
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      if (e.dataTransfer.types.includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
    },
  };

  return {
    /** チップに出すもの（選んだ画像はプレビューの URL 付き） */
    files: files.map((f) => (f.preview ? { ...f, previewUrl: previews.of(f.key, f.file) } : f)),
    dragging,
    addFiles,
    addChat,
    removeFile,
    clear,
    onPaste,
    dropProps,
    /** アップロードの途中のものがあるか */
    uploading,
    /** アップロードできた添付 */
    attachments: uploadedOf(files),
  };
}
