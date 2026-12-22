import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiError } from "@/foundation/ui/api/http";
import { stampOf } from "@shared/foundation/leave";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { useQuery } from "@/foundation/ui/query/useQuery";
import { toError } from "@/foundation/ui/query/queryState";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { createDraftKeeper, type DraftKeeper } from "./draftKeeper";
import { DRAFT_LOST_TEXT, draftOf, freshAction, rebaseDocument, startDocument, statusAfterEdit, type DocumentFile, type DocumentStatus } from "./documentState";
import type { DocumentState, UseDocumentOptions } from "./documentTypes";
import { notifyUnsavedChange, registerUnsaved, useUnsavedSurface } from "./unsaved";

interface Opened {
  key: string;
  base: DocumentFile;
}

/**
 * 開いて保存する文書 1 つ（ファイル・ノートの 2 つの実装を 1 つにしたもの）。保存は呼んだときだけ（書いている間は保存しない）。
 * 保存は開いたときの指紋と比べ、ほかで変わっていれば conflict にする。書きかけがなく、ほかで変わったら黙って読み直す。
 * draft を渡せば、書きかけを離れても・アプリを閉じても残し、開き直したら戻す（指紋が同じなら dirty、違えば conflict。読み書きは draftKeeper.ts）。
 * 未保存の登録簿（unsaved.ts）に出すので、⌘⇧S・離れる前の確かめが置き場所を問わず数える
 */
export function useDocument<F extends DocumentFile = DocumentFile>({
  key,
  source,
  refetchOn,
  deps,
  refetchOnFocus = true,
  onSaved,
  onDiscarded,
  draft,
  draftFits,
  draftLostText = () => DRAFT_LOST_TEXT,
  exit,
  title,
  surface: ownSurface,
  tab,
  file: place,
}: UseDocumentOptions<F>): DocumentState<F> {
  const surface = useUnsavedSurface(ownSurface);
  const loaded = useQuery<F>(key, (signal) => source.read(signal), {
    refetchOn,
    deps,
    refetchOnFocus,
    same: (a, b) => a.hash === b.hash && a.content === b.content,
  });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [initial, setInitial] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [rebuilt, setRebuilt] = useState(0);
  const [status, setStatus] = useState<DocumentStatus>("loading");
  const [changedOnDisk, setChangedOnDisk] = useState(false);
  const [saveError, setSaveError] = useState<Error | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  const [draftLost, setDraftLost] = useState<string | null>(null);
  // いま書いてある中身と、開いている文書（描き直しを待たずに読む。保存してすぐ閉じたときも、保存したあとの中身と比べるように）
  const text = useRef<string | null>(null);
  const current = useRef<Opened | null>(null);
  // 開いている文書の書きかけの控え（開くたびに作る。draft がなければ null）
  const keeper = useRef<DraftKeeper | null>(null);

  const changeBase = (next: Opened) => {
    current.current = next;
    setOpened(next);
  };
  const openKeeper = (of: string): DraftKeeper | null =>
    draft ? createDraftKeeper({ read: () => readSetting(draft(of)), write: (d) => (d === null || !draftFits || draftFits(of, d)) && writeSetting(draft(of), d), onWritten: (kept) => setDraftLost(kept ? null : draftLostText(of)) }) : null;
  /** 保存の元が替わった: いまの文をすぐ残し直す（保存したものと同じなら消す） */
  const keepNow = (o: Opened) => {
    const left = draftOf(text.current ?? o.base.content, o.base);
    if (left === null) return keeper.current?.clear();
    keeper.current?.changed(left);
    keeper.current?.flush();
  };
  /** 中身を入れ直す（読み込んだ・読み直した・捨てた）。書きかけは捨てる */
  const startFrom = (o: Opened, body: string, next: DocumentStatus) => {
    changeBase(o);
    text.current = body;
    setInitial(body);
    setDirty(body !== o.base.content);
    setStatus(next);
    setChangedOnDisk(next === "conflict");
    setSaveError(undefined);
    setDraftLost(null);
    setRevision((n) => n + 1);
  };
  /** いまの文を、保存の元 base（同じ文か、書き始めたときの指紋に戻った中身）に合わせる */
  const adopt = (base: DocumentFile) => {
    const next = { key, base };
    changeBase(next);
    keepNow(next);
    setDirty(text.current !== base.content);
    setStatus(text.current === base.content ? "saved" : "dirty");
    setChangedOnDisk(false);
    setSaveError(undefined);
  };

  // 開いたあとで読めなくなった（外で消された・ノートのフォルダが変わった）。その間は編集の部品が外れるので、読めるようになったら
  // 書き始めの中身を書いてあるものに入れ直して作り直す（書き始めのままだと、書きかけが見えないまま未保存と出て、保存すると見えない中身を書く）
  const missing = useRef(false);
  const onMissing = useEffectEvent(() => {
    if (current.current?.key === key) missing.current = true;
  });
  // 読み込んだら書き始める。開いたあとに届いた中身は、ほかで変わったかを見る
  const onFile = useEffectEvent((f: DocumentFile) => {
    const now = current.current;
    if (now?.key !== key) {
      missing.current = false;
      keeper.current = openKeeper(key);
      const start = startDocument(f, keeper.current?.load() ?? null);
      if (start.dropDraft) keeper.current?.clear();
      startFrom({ key, base: start.base }, start.text, start.status);
      return;
    }
    if (missing.current) {
      missing.current = false;
      setInitial(text.current ?? now.base.content);
      setRevision((n) => n + 1);
    }
    const action = freshAction(now.base, text.current ?? now.base.content, f);
    if (action === "reload") startFrom({ key, base: f }, f.content, "saved");
    else if (action === "adopt") adopt(f);
    else if (action === "conflict") {
      setStatus("conflict");
      setChangedOnDisk(true);
    }
  });
  const file = loaded.data;
  useEffect(() => {
    if (file) onFile(file);
    else onMissing();
  }, [file]);

  const afterSave = useEffectEvent(() => onSaved?.());
  const afterDiscard = useEffectEvent(() => onDiscarded?.());
  const save = async ({ force = false }: { force?: boolean } = {}): Promise<boolean> => {
    const now = current.current;
    const content = text.current;
    if (!now || content === null) return true;
    if (content === now.base.content && !force) return true;
    setStatus("saving");
    // 書く・失敗の受け取りと、そのあとの様子の入れ直しを分ける（try の中に条件の式を置くと React Compiler が外す）
    const expected = force ? null : now.base.hash;
    const kept = keeper.current;
    const written = await source.write(content, expected).then(
      (saved) => ({ saved }),
      (error: unknown) => ({ error }),
    );
    const moved = current.current?.key !== now.key;
    if ("error" in written) {
      if (moved) return false;
      if (written.error instanceof ApiError && written.error.status === 409) {
        setStatus("conflict");
        setChangedOnDisk(true);
      } else {
        setStatus("error");
        setSaveError(toError(written.error));
      }
      return false;
    }
    const next = { key: now.key, base: { content, hash: written.saved.hash } };
    // 保存している間に別の文書へ移っていれば、前の文書の指紋は入れない（残した書きかけが保存したものと同じなら消す）
    if (moved) {
      if (kept?.keeps(content)) kept.clear();
      return true;
    }
    changeBase(next);
    keepNow(next);
    setDirty(text.current !== content);
    setStatus(text.current === content ? "saved" : "dirty");
    setChangedOnDisk(false);
    setSaveError(undefined);
    afterSave();
    return true;
  };
  const saveNow = useEffectEvent(() => save());
  const setText = (value: string) => {
    text.current = value;
    const now = current.current;
    if (!now) return;
    setDirty(value !== now.base.content);
    setStatus((s) => statusAfterEdit(s, value, now.base));
    keeper.current?.changed(draftOf(value, now.base));
  };

  const reload = async () => {
    const fresh = await source.read(new AbortController().signal);
    keeper.current?.clear();
    startFrom({ key, base: fresh }, fresh.content, "saved");
    setRebuilt((n) => n + 1);
  };
  /** 書きかけを待たずに残す（別の文書へ移る・閉じる・ページを離れるとき。保存はしない）。of は開いていた文書の見分け */
  const flush = (of: string) => {
    if (current.current?.key === of) keeper.current?.flush();
  };
  useEffect(() => () => flush(key), [key]);
  useWindowEvent("pagehide", () => flush(key), Boolean(draft));
  const discard = () => {
    // 書いたものを保存したものに戻す（閉じるときに、捨てた書きかけをまた残さないように。開いたままなら、捨てた文が見えたまま保存済みにならないように）
    const now = current.current;
    const written = text.current;
    afterDiscard();
    if (now?.key !== key || written === null) return () => {};
    keeper.current?.clear();
    // ほかで変わっていたら、いまの中身から（書き始めたときの指紋のままだと、次の保存が必ず断られる）
    const base = changedOnDisk && loaded.data ? { content: loaded.data.content, hash: loaded.data.hash } : now.base;
    startFrom({ key, base }, base.content, "saved");
    setRebuilt((n) => n + 1);
    return () => {
      // 別の文書へ移った・もう書き始めていたら戻さない
      if (current.current?.key !== key || text.current !== base.content) return;
      startFrom(now, written, changedOnDisk ? "conflict" : "dirty");
      setRebuilt((n) => n + 1);
      keepNow(now);
    };
  };
  const discardNow = useEffectEvent(discard);
  // ほかの所（同じ文書を開いた別のタブ・ウィンドウ）が同じ文を保存した
  const settleNow = useEffectEvent((hash: string) => {
    if (current.current?.key === key && text.current !== null) adopt({ content: text.current, hash });
  });
  const rekeepNow = useEffectEvent(() => {
    const now = current.current;
    if (now?.key === key) keepNow(now);
  });
  const rebase = (edit: (text: string) => string, from: string | null, to: string): string | null => {
    const now = current.current;
    const next = now?.key === key ? rebaseDocument({ base: now.base, text: text.current ?? now.base.content, status, loadedHash: loaded.data?.hash ?? null }, edit, from, to) : null;
    if (!next) return null;
    changeBase({ key, base: next.base });
    text.current = next.text;
    setDirty(next.text !== next.base.content);
    setStatus(next.status);
    setChangedOnDisk(next.changedOnDisk);
    keepNow({ key, base: next.base });
    return next.text;
  };

  // ⌘⇧S・離れる前の確かめが数えるよう、この文書の様子と操作を登録簿に出す
  useEffect(
    () =>
      registerUnsaved({
        key,
        surface,
        title,
        dirty: () => {
          const now = current.current;
          return now?.key === key && text.current !== null && text.current !== now.base.content;
        },
        save: async () => ((await saveNow()) ? { ok: true, hash: current.current?.base.hash ?? null } : { ok: false }),
        discard: () => discardNow(),
        stamp: () => stampOf(text.current ?? ""),
        step: "body",
        exit,
        kept: () => {
          flush(key);
          return text.current !== null && (keeper.current?.keeps(text.current) ?? false);
        },
        settle: (hash) => settleNow(hash),
        rekeep: draft ? () => rekeepNow() : undefined,
        flush: draft ? () => flush(key) : undefined,
        tab,
        file: place && { root: place.root, path: place.path },
      }),
    [key, surface, title, draft, exit, tab, place?.root, place?.path],
  );
  // タブの「●」など、書きかけの有無を読む所に知らせる
  useEffect(() => notifyUnsavedChange(), [dirty]);

  const mine = opened?.key === key;
  return {
    status: mine ? status : loaded.error ? "error" : "loading",
    file: loaded.data,
    base: mine ? opened.base : null,
    dirty: mine && dirty,
    initial: mine ? initial : null,
    revision,
    rebuilt,
    changedOnDisk: mine && changedOnDisk,
    draftLost: mine && dirty ? draftLost : null,
    error: loaded.error ?? saveError,
    text: () => text.current,
    setText,
    save,
    reload,
    discard,
    rebase,
  };
}
