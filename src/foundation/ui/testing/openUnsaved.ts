import { onTestFinished } from "vitest";
import { stampOf } from "@shared/foundation/leave";
import { registerUnsaved, type UnsavedEntry } from "@/foundation/ui/document/unsaved";

/** 未保存の登録簿に文書を出すテスト補助（省いた項目は、書きかけのない・聞く扱いの文書。テストが終わったら外す）。外す関数を返す */
export function openUnsaved(entry: Partial<UnsavedEntry> & Pick<UnsavedEntry, "key">): () => void {
  const off = registerUnsaved({
    surface: "files",
    title: entry.key,
    dirty: () => false,
    save: async () => ({ ok: true, hash: null }),
    discard: () => {},
    stamp: () => stampOf(""),
    step: "body",
    exit: "ask",
    kept: () => false,
    ...entry,
  });
  onTestFinished(off);
  return off;
}

/** 書きかけのある文書 1 つ（文・保存した回数・捨てたか・控えを残し直した回数を持つ。text を替えると書き足したことになる） */
export function openDirtyDocument(entry: Partial<UnsavedEntry> & Pick<UnsavedEntry, "key">, text = "書きかけ") {
  const doc = { text, saved: "", saves: 0, discarded: false, rekept: 0, onSave: () => {}, ok: true };
  const off = openUnsaved({
    dirty: () => doc.text !== doc.saved,
    stamp: () => stampOf(doc.text),
    save: async () => {
      const sent = doc.text;
      doc.saves++;
      doc.onSave();
      if (!doc.ok) return { ok: false };
      doc.saved = sent;
      return { ok: true, hash: stampOf(sent) };
    },
    settle: () => void (doc.saved = doc.text),
    discard: () => {
      const written = doc.text;
      doc.discarded = true;
      doc.text = doc.saved;
      return () => {
        doc.discarded = false;
        doc.text = written;
      };
    },
    rekeep: () => void doc.rekept++,
    ...entry,
  });
  return Object.assign(doc, { off });
}
