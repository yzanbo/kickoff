import { Facet } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { noteFileKindOf } from "@shared/notes/fileKinds";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { PendingPaste } from "./pendingPaste";

// メニューではクリップボードを読む前に挿入先を覚える。キー操作の文字の貼り付けは CodeMirror に任せる。
type ReceiveImages = (view: EditorView, input: Promise<File[] | string>, dropAt?: number, inCell?: boolean) => void;

export const imageReceiver = Facet.define<ReceiveImages, ReceiveImages | null>({ combine: (values) => values[0] ?? null });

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
  const events = EditorView.domEventHandlers({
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
  return [pending, imageReceiver.of(receive), events];
}

// 挿入先はエディタごとに管理する。ノートを閉じた後は、遅れて届いた画像をほかの本文に書き込まない。
const pending = ViewPlugin.define(() => ({
  pastes: new Set<PendingPaste>(),
  update(update: ViewUpdate) {
    if (update.docChanged) for (const paste of this.pastes) paste.map(update.changes);
  },
  destroy() {
    for (const paste of this.pastes) paste.range = null;
    this.pastes.clear();
  },
}));

export interface ImageActions {
  save: (file: File) => Promise<string>;
  insert: (view: EditorView, range: { from: number; to: number }, content: string | string[], inCell: boolean) => void;
}

export function receiveImages(actions: ImageActions): ReceiveImages {
  return (view, input, dropAt, inCell = false) => {
    const tracker = view.plugin(pending);
    if (!tracker) return;
    const { from, to } = view.state.selection.main;
    const paste = new PendingPaste({ from: dropAt ?? from, to: dropAt ?? to });
    tracker.pastes.add(paste);
    if (!view.hasFocus) view.focus();
    void paste.run(input, {
      active: () => view.dom.isConnected && view.dom.getClientRects().length > 0 && !view.state.readOnly,
      save: actions.save,
      insert: (range, content) => actions.insert(view, range, content, inCell),
    }).then((errors) => {
      if (errors.length) void alert("画像を添付できませんでした", errors.join("\n"));
    }, reportFailure("貼り付けられませんでした")).finally(() => tracker.pastes.delete(paste));
  };
}
