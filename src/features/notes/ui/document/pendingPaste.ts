import type { ChangeDesc } from "@codemirror/state";
import { errorMessage } from "@shared/foundation/errors";
import { MAX_NOTE_ASSET_BYTES } from "@shared/notes/fileKinds";

interface Range {
  from: number;
  to: number;
}

interface PasteActions {
  active: () => boolean;
  save: (file: File) => Promise<string>;
  insert: (range: Range, content: string | string[]) => void;
}

/** 選択した本文が書き換わったら置き換えを中止する。空の挿入位置で後から打った文字は画像の後ろに残す。 */
function mapImageRange(range: Range, changes: ChangeDesc): Range | null {
  const { from, to } = range;
  if (from === to) {
    const pos = changes.mapPos(from, -1);
    return changes.touchesRange(from) === "cover" ? null : { from: pos, to: pos };
  }
  let overwritten = false;
  changes.iterChangedRanges((start, end) => {
    if (start < to && end > from) overwritten = true;
  });
  return overwritten ? null : { from: changes.mapPos(from, 1), to: changes.mapPos(to, -1) };
}

/** 読み取り開始時の書類・範囲にだけ挿入する。処理中の選択変更で挿入位置を取り直さない。 */
export class PendingPaste {
  constructor(public range: Range | null) {}

  map(changes: ChangeDesc, afterImages = false) {
    const range = this.range;
    if (!range) return;
    let after: number | null = null;
    if (afterImages) changes.iterChangedRanges((start, end, _newStart, newEnd) => {
      if (start === range.from && end === range.to) after = newEnd;
    });
    this.range = after === null ? mapImageRange(range, changes) : { from: after, to: after };
  }

  async run(input: Promise<File[] | string>, actions: PasteActions, previous?: Promise<void>): Promise<string[]> {
    const valid = () => this.range && actions.active();
    const errors: string[] = [];
    const saved: string[] = [];
    const value = await input;
    if (typeof value === "string") {
      await previous;
      if (value && valid() && this.range) actions.insert(this.range, value);
      return errors;
    }
    for (const file of value) {
      if (!valid()) break;
      try {
        if (file.size > MAX_NOTE_ASSET_BYTES) throw new Error("添付できる画像は 1 枚 50 MiB までです");
        saved.push(await actions.save(file));
      } catch (error) {
        errors.push(`${file.name || "画像"}：${errorMessage(error)}`);
      }
    }
    await previous;
    if (!valid() || !this.range) {
      errors.push("ノートまたは挿入位置が変わったため、本文への挿入を中止しました。");
      if (saved.length) errors.push("保存済みの画像", ...saved);
    } else if (saved.length) {
      actions.insert(this.range, saved);
    }
    return errors;
  }
}

/** 保存は並行できる。本文への挿入を受け付けた順に行い、同じ場所なら先に入れた画像の直後に続ける。 */
export class PasteQueue {
  private pastes = new Set<PendingPaste>();
  private tail = Promise.resolve();
  private insertingImages = false;

  map(changes: ChangeDesc) {
    for (const paste of this.pastes) paste.map(changes, this.insertingImages);
  }

  cancel() {
    for (const paste of this.pastes) paste.range = null;
    this.pastes.clear();
  }

  run(range: Range, input: Promise<File[] | string>, actions: PasteActions) {
    const paste = new PendingPaste(range);
    this.pastes.add(paste);
    const previous = this.tail;
    const result = paste.run(input, {
      ...actions,
      insert: (at, content) => {
        this.insertingImages = Array.isArray(content);
        try {
          actions.insert(at, content);
        } finally {
          this.insertingImages = false;
        }
      },
    }, previous).finally(() => this.pastes.delete(paste));
    this.tail = Promise.allSettled([previous, result]).then(() => undefined);
    return result;
  }
}
