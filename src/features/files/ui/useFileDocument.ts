import { useState } from "react";
import type { FileContent } from "@shared/foundation/fileTypes";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { useDocument } from "@/foundation/ui/document/useDocument";
import { baseName } from "@/foundation/ui/lib/format";
import { errorText } from "@/foundation/ui/query";
import { ApiError } from "@/foundation/ui/api/http";
import { discardLeave, listLeave } from "@/foundation/ui/document/leaveLocal";
import { useOptionalSetting } from "@/foundation/ui/hooks/useSetting";
import type { WorkplaceRef } from "@/foundation/ui/workplace/workplace";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import type { FilesGitStatus } from "./filesGit";
import { filesApi } from "./api";
import { fileDocKey, fileDraftFits, fileDraftLostText, fileDraftOf } from "./fileDrafts";

interface Options {
  target: WorkplaceRef;
  path: string;
  line?: number;
  git: FilesGitStatus;
  onSaved?: () => void;
  /** 置いたタブ（未保存の登録簿の tab） */
  tab?: string;
}

/**
 * 作業場所のファイル 1 つを文書の土台（useDocument）で開く。Git の状態を取り直した回（version）ごとに、ほかで変わっていないか読み直す。
 * バイナリ・途中までのファイルは編集しない（base が null）。見出しの様子の文（保存しました・失敗の理由・● 未保存・行と変更の有無）もここで決める
 */
export function useFileDocument({ target, path, line, git, onSaved, tab }: Options) {
  const root = workplaceKey(target);
  const key = fileDocKey(root, path);
  // 保存しました（次に書くまで出す）
  const [savedNote, setSavedNote] = useState(false);
  const doc = useDocument<FileContent>({
    key,
    source: {
      read: (signal) => filesApi("GET /api/projects/:projectId/file", workdirInput(target, { path }), { signal }),
      write: (content, hash) => filesApi("PUT /api/projects/:projectId/file", { ...workdirInput(target), body: { path, content, base_hash: hash } }),
    },
    deps: [git.version],
    refetchOnFocus: false,
    onSaved: () => {
      setSavedNote(true);
      onSaved?.();
    },
    draft: fileDraftOf(path),
    draftFits: fileDraftFits,
    draftLostText: fileDraftLostText,
    exit: "ask",
    title: baseName(path),
    surface: "files",
    tab,
    file: { root, path },
  });
  const file = doc.file;
  // 外で消された（保存する先がない）。開き直したあとなら、文は控えにだけ残っている
  const [stored, setStored] = useOptionalSetting(fileDraftOf(path)?.(key), null);
  const lost = doc.file === undefined && doc.error instanceof ApiError && doc.error.status === 404;
  const gone =
    lost && doc.dirty
      ? { text: () => doc.text() ?? "", discard: () => void discardLeave(listLeave((e) => e.key === key)) }
      : lost && stored !== null
        ? { text: () => stored.text, discard: () => setStored(null) }
        : null;
  const base = file && !file.binary && !file.truncated ? doc.base : null;
  const saveFailed = base && doc.status === "error" ? errorText(doc.error) : null;
  const change = git.changeOf(path);
  const text = savedNote ? "保存しました" : (saveFailed || (doc.dirty ? "● 未保存" : [line !== undefined && `${line} 行目`, git.repo && (change ? "変更あり" : "変更なし")].filter(Boolean).join("・")));
  return {
    key,
    doc,
    file,
    /** 編集の始まり（開いたとき・保存したときの中身と指紋。編集しないファイル・まだ読み込んでいなければ null） */
    base,
    /** 読むだけの表（大きすぎて途中まで） */
    readOnly: Boolean(file && !file.binary && file.truncated),
    /** 書きかけを残せないときの知らせ（残せていれば null） */
    draftNotice: doc.draftLost,
    /** 書きかけのまま、ファイルがなくなった（写すか捨てる。なければ null） */
    gone,
    loadError: file === undefined && doc.error ? errorText(doc.error) : null,
    state: { text, error: Boolean(saveFailed) && !savedNote, unsaved: doc.dirty && !savedNote && !saveFailed },
    /** 編集の部品の中身が変わった（書いた・ほかで変わって読み直した。書いたときだけ「保存しました」を消す） */
    change: (value: string) => {
      doc.setText(value);
      if (value !== doc.base?.content) setSavedNote(false);
    },
    /** ほかで変わった中身を読み直す（書きかけを捨て、編集の部品を作り直す） */
    reload: () => void doc.reload(),
  };
}
