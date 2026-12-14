import type { ChangeDesc } from "@codemirror/state";
import { errorMessage } from "@shared/foundation/errors";
import { MAX_NOTE_ASSET_BYTES } from "@shared/notes/fileKinds";

interface Range {
  from: number;
  to: number;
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

  map(changes: ChangeDesc) {
    if (this.range) this.range = mapImageRange(this.range, changes);
  }

  async run(input: Promise<File[] | string>, actions: {
    active: () => boolean;
    save: (file: File) => Promise<string>;
    insert: (range: Range, content: string | string[]) => void;
  }): Promise<string[]> {
    const valid = () => this.range && actions.active();
    const errors: string[] = [];
    const saved: string[] = [];
    const value = await input;
    if (typeof value === "string") {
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
    if (!valid() || !this.range) {
      errors.push("ノートまたは挿入位置が変わったため、本文への挿入を中止しました。");
      if (saved.length) errors.push("保存済みの画像", ...saved);
    } else if (saved.length) {
      actions.insert(this.range, saved);
    }
    return errors;
  }
}
