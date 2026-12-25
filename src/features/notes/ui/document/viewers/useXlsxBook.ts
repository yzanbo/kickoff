import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Workbook } from "exceljs";
import { errorMessage } from "@shared/foundation/errors";
import type { NoteArea } from "@shared/notes/areas";
import { ApiError } from "@/foundation/ui/api/http";
import type { DocumentStatus } from "@/foundation/ui/document/documentState";
import { notifyUnsavedChange, registerUnsaved, useUnsavedSurface } from "@/foundation/ui/document/unsaved";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { pathTitle } from "@/foundation/ui/pathNames";
import { noteDocKey, noteFileRoot } from "@/features/notes/ui/noteLeave";
import { applyXlsxInput, xlsxEditText } from "./xlsxCellModel";
import { openXlsx, readXlsxFile, saveXlsx } from "./xlsxIo";
import { visibleXlsxSheets, withXlsxCell, xlsxSheetView, type XlsxSheetView } from "./xlsxSheetModel";
import { useNoteFile } from "./useNoteFile";

/** ブックを読む様子（tooLarge = 大きすぎて読まない / failed = 読めなかった） */
export type XlsxLoad = { status: "loading" } | { status: "tooLarge" } | { status: "failed"; message: string } | { status: "ready" };

interface Opened {
  lossy: string[];
  sheets: { index: number; name: string }[];
}

/**
 * Excel のブック 1 つの様子と操作（ファイルの名前と題名は useNoteFile）。開いたときの指紋で保存し（ほかで変わっていれば conflict）、
 * 一覧の版が変わったら（外で直された・自分の保存）中身の指紋を比べ、書きかけがなければ黙って読み直し、あれば conflict にする。
 * 書きかけは残さない（notes:draft は文字の書きかけだけ。ブックは大きく、閉じたら捨てる。離れる前に未保存の登録簿で聞く）。
 * 保存すると消える部品（lossy）があるブックと隠しファイルは見るだけ
 */
export function useXlsxBook({ projectId, area, path, onRenamed }: { projectId: number; area: NoteArea; path: string; onRenamed: (path: string) => void }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [load, setLoad] = useState<XlsxLoad>({ status: "loading" });
  const [sheet, setSheet] = useState(0);
  const [view, setView] = useState<XlsxSheetView | null>(null);
  const [status, setStatus] = useState<DocumentStatus>("loading");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [recheck, setRecheck] = useState(0);
  // 読み込んだブック・開いたときの指紋・見ているシートの名前（保存・読み直しの await のあとでも、いまの値を読む）
  const book = useRef<Workbook | null>(null);
  const base = useRef<string | null>(null);
  const sheetName = useRef<string | null>(null);
  // 書き換えた回数と、保存した時点の回数（違えば書きかけがある。保存している間に書いた分を数え落とさない）
  const edits = useRef(0);
  const [openId] = useState(() => crypto.randomUUID());
  const savedEdits = useRef(0);
  const saving = useRef<Promise<boolean> | null>(null);
  // 保存している間に届いた版の知らせ（自分の保存かもしれないので、保存の指紋が入ってから比べる）
  const pending = useRef(false);
  const seq = useRef(0);
  const isDirty = () => edits.current !== savedEdits.current;

  const apply = (workbook: Workbook, lossy: string[], hash: string) => {
    const sheets = visibleXlsxSheets(workbook);
    const index = sheets.find((s) => s.name === sheetName.current)?.index ?? sheets[0]?.index ?? 0;
    const ws = workbook.worksheets.at(index);
    book.current = workbook;
    base.current = hash;
    sheetName.current = ws?.name ?? null;
    savedEdits.current = edits.current;
    setOpened({ lossy, sheets });
    setSheet(index);
    setView(ws ? xlsxSheetView(ws) : null);
    setLoad({ status: "ready" });
    setStatus("saved");
    setDirty(false);
    setSaveError(null);
  };

  const finishSave = (result: { hash: string } | { error: unknown }, at: number): boolean => {
    saving.current = null;
    if ("error" in result) {
      if (result.error instanceof ApiError && result.error.status === 409) setStatus("conflict");
      else {
        setStatus("error");
        setSaveError(errorMessage(result.error));
      }
      return false;
    }
    base.current = result.hash;
    savedEdits.current = at;
    setDirty(isDirty());
    setStatus(isDirty() ? "dirty" : "saved");
    setSaveError(null);
    return true;
  };

  /** 保存（書きかけがなければ何もしない。force は指紋なしで上書き）。保存できた（要らなかった）か。409 なら conflict にする */
  const save = async ({ force = false }: { force?: boolean } = {}): Promise<boolean> => {
    const running = saving.current;
    if (running) return running.then(() => save({ force }));
    const workbook = book.current;
    if (!workbook || (!force && !isDirty())) return true;
    const at = edits.current;
    setStatus("saving");
    const done = saveXlsx(workbook, { projectId, area, path, baseHash: force ? null : base.current })
      .then((hash) => ({ hash }), (error: unknown) => ({ error }))
      .then((result) => finishSave(result, at));
    saving.current = done;
    const ok = await done;
    if (pending.current) setRecheck((n) => n + 1);
    return ok;
  };
  const saver = useLatest(save);
  const file = useNoteFile({ projectId, area, path, onRenamed, save: () => saver.current() });
  const url = file.url;
  const editable = !file.readOnly && load.status === "ready" && opened !== null && opened.lossy.length === 0;

  /** ファイルを読んで比べる（force は書きかけを捨てて読み直す）。開く前・指紋が違い書きかけがないときだけ入れ替える */
  const sync = async (target: string, force = false) => {
    if (saving.current) {
      pending.current = true;
      return;
    }
    pending.current = false;
    const n = ++seq.current;
    const read = await readXlsxFile(target).then((data) => ({ data }), (error: unknown) => ({ error }));
    if (n !== seq.current) return;
    if ("error" in read) {
      if (!book.current) setLoad({ status: "failed", message: errorMessage(read.error) });
      return;
    }
    if (read.data === "tooLarge") {
      if (isDirty()) setStatus("conflict");
      else setLoad({ status: "tooLarge" });
      return;
    }
    if (!force && read.data.hash === base.current) return;
    if (!force && isDirty()) return setStatus("conflict");
    const parsed = await openXlsx(read.data.data).then((o) => ({ o }), (error: unknown) => ({ error }));
    if (n !== seq.current) return;
    // 読んでいる間に書き始めていたら入れ替えない（書いたものを黙って捨てない）
    if (!force && isDirty()) return setStatus("conflict");
    if ("error" in parsed) setLoad({ status: "failed", message: errorMessage(parsed.error) });
    else apply(parsed.o.workbook, parsed.o.lossy, read.data.hash);
  };
  const onVersion = useEffectEvent((target: string) => void sync(target));
  useEffect(() => {
    if (file.loaded && !file.missing) onVersion(url);
  }, [url, file.loaded, file.missing, recheck]);

  /** 書きかけを捨てて読み直す（ほかで変わったときの「読み直す」・離れる前に「保存しない」を選んだとき） */
  const reload = () => {
    savedEdits.current = edits.current;
    setDirty(false);
    setStatus("saved");
    void sync(url, true);
  };

  /** 離れる前の確かめの「保存しない」: 捨てて読み直す。返す関数は、書いていたブックに戻す */
  const discard = () => {
    const written = { workbook: book.current, hash: base.current, lossy: opened?.lossy ?? [] };
    reload();
    return () => {
      if (!written.workbook || written.hash === null) return;
      // 読んでいる途中の読み直しは、入れ替えさせない
      seq.current++;
      apply(written.workbook, written.lossy, written.hash);
      touched();
    };
  };

  const touched = () => {
    edits.current++;
    setDirty(true);
    setStatus((s) => (s === "conflict" ? s : "dirty"));
  };
  const worksheet = () => book.current?.worksheets.at(sheet);

  // ⌘⇧S・離れる前の確かめが数えるよう、この文書の様子と操作を登録簿に出す（題名の書き換えは useNoteTitle が同じ key で出す）
  const surface = useUnsavedSurface("notes");
  const key = noteDocKey(projectId, area, path);
  const root = noteFileRoot(projectId, area);
  const entry = useLatest({ isDirty, save, discard });
  useEffect(
    () =>
      registerUnsaved({
        key,
        surface,
        title: pathTitle(path, area),
        dirty: () => entry.current.isDirty(),
        save: async () => ((await entry.current.save()) ? { ok: true, hash: base.current } : { ok: false }),
        discard: () => entry.current.discard(),
        // ブックの中身は比べられないので、開いた所ごとに別のものとして扱う
        stamp: () => `${openId}:${edits.current}`,
        step: "body",
        exit: "ask",
        kept: () => false,
        file: { root, path },
      }),
    [key, surface, root, path, openId],
  );
  useEffect(() => notifyUnsavedChange(), [dirty]);

  return {
    file,
    load,
    status,
    saveError,
    /** 保存すると消える部品の呼び名（あれば見るだけ） */
    lossy: opened?.lossy ?? [],
    sheets: opened?.sheets ?? [],
    sheet,
    view,
    editable,
    save,
    reload,
    selectSheet: (index: number) => {
      const ws = book.current?.worksheets.at(index);
      if (!ws) return;
      sheetName.current = ws.name;
      setSheet(index);
      setView(xlsxSheetView(ws));
    },
    /** セルを書いている途中の文の初め（数は表示形式なしの元の数） */
    editTextAt: (r: number, c: number): string => {
      const cell = worksheet()?.findCell(r, c);
      return cell ? xlsxEditText(cell) : "";
    },
    /** セルの値を書き換える（書式は残す。式のセル・変わらない値は何もしない） */
    setCell: (r: number, c: number, text: string) => {
      const ws = worksheet();
      if (!ws || !editable || !view || (!ws.findCell(r, c) && text === "")) return;
      if (!applyXlsxInput(ws.getCell(r, c), text)) return;
      touched();
      setView(withXlsxCell(view, ws, r, c));
    },
    /**
     * 最後の行の下に行を足す（書式は上の行から受け継ぐ）。途中には入れない（exceljs は式・結合・条件付き書式の参照をずらさないため）。
     * 足した行の番号（足せなければ null）
     */
    addRow: (): number | null => {
      const ws = worksheet();
      if (!ws || !editable || !view || view.rowsCut) return null;
      const target = Math.max(ws.rowCount, view.rows.length) + 1;
      if (ws.rowCount > 0 && target === ws.rowCount + 1) ws.addRow([], "i");
      else ws.getRow(target);
      touched();
      setView(xlsxSheetView(ws));
      return target;
    },
  };
}
