import { EditorView } from "@codemirror/view";
import { noteFileKindOf } from "@shared/notes/fileKinds";

// メニューではクリップボードを読む前に挿入先を覚える。キー操作の文字の貼り付けは CodeMirror に任せる。
export type ReceiveImages = (view: EditorView, input: Promise<File[] | string>, dropAt?: number) => void;

export function imageFiles(files: FileList | readonly File[]): File[] {
  return Array.from(files).filter((file) => file.type.startsWith("image/") || noteFileKindOf(file.name) === "image");
}

export async function readNoteClipboard(): Promise<File[] | string> {
  const clipboard = navigator.clipboard;
  if (!clipboard.read) return clipboard.readText();
  const items = await clipboard.read();
  const files: File[] = [];
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) files.push(new File([await item.getType(type)], "", { type }));
  }
  if (files.length) return files;
  const text = items.find((item) => item.types.includes("text/plain"));
  return text ? (await text.getType("text/plain")).text() : "";
}

export function imageInput(receive: ReceiveImages) {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const files = imageFiles(event.clipboardData?.files ?? []);
      if (!files.length) return false;
      receive(view, Promise.resolve(files));
      return true;
    },
    dragover(event) {
      if (!event.dataTransfer?.types.includes("Files")) return false;
      event.dataTransfer.dropEffect = "copy";
      return true;
    },
    drop(event, view) {
      const files = imageFiles(event.dataTransfer?.files ?? []);
      if (!files.length) return false;
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
      receive(view, Promise.resolve(files), at);
      return true;
    },
  });
}
