// AI の設定タブの状態と操作の hook（一覧・開く・保存・SSE・未保存登録・AI 画面説明）
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AiConfigFileContent, AiConfigList as AiConfigListData, AiConfigSaveResult } from "@shared/aiConfig/types";
import { errorMessage } from "@shared/foundation/errors";
import type { EditorCursor } from "@/features/userView/ui";
import type { ProjectViewContext } from "@/features/projects/ui";
import { useServerEvent } from "@/foundation/ui/api/events";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { useUnsavedSurface } from "@/foundation/ui/document/unsaved";
import { useLatest, useLatestInto } from "@/foundation/ui/hooks/useLatest";
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { afterSave, effectNoticeText, setActiveAiConfigView, shouldReloadOnChatEvent } from "./aiConfigModel";
import { aiConfigApi } from "./api";
import { useAiConfigActions } from "./useAiConfigActions";
import { useAiConfigUnsaved } from "./useAiConfigUnsaved";
import { validateConfigSyntax, type SyntaxErrorInfo } from "./validateSyntax";

export function useAiConfigPane(ctx: ProjectViewContext) {
  const projectId = ctx.project.id;
  const workplace = useWorkplace(projectId, ctx.worktree);
  const worktree = workplace.worktree;
  const viewSurface = ctx.place === "toolPanel" ? `side-${projectId}` : `project-${projectId}`;
  const surface = useUnsavedSurface(viewSurface);

  const [list, setList] = useState<AiConfigListData | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [openLine, setOpenLine] = useState<number | undefined>(undefined);
  const [file, setFile] = useState<AiConfigFileContent | null>(null);
  const [draft, setDraft] = useState("");
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syntaxError, setSyntaxError] = useState<SyntaxErrorInfo | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [externalChanged, setExternalChanged] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [editorGen, setEditorGen] = useState(0);

  const valueRef = useRef<(() => string) | null>(null);
  const cursorRef = useRef<(() => EditorCursor | null) | null>(null);
  const loadSnapshotsRef = useRef<((p: string) => Promise<void>) | null>(null);
  const resetHistoryRef = useRef<(() => void) | null>(null);
  const openSeqRef = useRef(0);
  const listSeqRef = useRef(0);
  const chatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dirty = file !== null && !file.read_only && draft !== file.content;
  // 見ている作業場所と、替えた回数（行って戻っても、前に頼んだ答えと見分ける）
  const [seen, setSeen] = useState({ projectId, worktree, moves: 0 });
  const latestRef = useLatest({ projectId, worktree, moves: seen.moves, file, draft, dirty, selectedPath, surface });

  /** 保存の元と書いている文を入れ直す（未保存の登録簿が、描き直しを待たずに読めるように latestRef にも入れる） */
  const settleAt = (nextFile: AiConfigFileContent, nextDraft: string) => {
    latestRef.current = { ...latestRef.current, file: nextFile, draft: nextDraft, dirty: nextDraft !== nextFile.content };
    setFile(nextFile);
    setDraft(nextDraft);
  };

  const clearNotices = () => {
    setError(null);
    setSyntaxError(null);
    setSaveNotice(null);
    setExternalChanged(false);
    resetHistoryRef.current?.();
    setRevealed(false);
  };

  const loadList = async () => {
    const cur = latestRef.current;
    const seq = ++listSeqRef.current;
    setListLoading(true);
    try {
      const data = await aiConfigApi("GET /api/projects/:projectId/ai-config/list", workdirInput({ projectId: cur.projectId, worktree: cur.worktree }));
      if (seq !== listSeqRef.current) return;
      setList(data);
      setListVersion((v) => v + 1);
    } catch (e) {
      if (seq !== listSeqRef.current) return;
      setError(errorMessage(e));
    }
    if (seq === listSeqRef.current) setListLoading(false);
  };

  /** 書きかけのあるファイルを離れてよいか聞く（同じファイルを開き直すなら聞かない）。聞いている間に作業場所が替わったら、頼みごとやめる */
  const mayLeave = async (filePath: string): Promise<boolean> => {
    const cur = latestRef.current;
    if (!cur.dirty || cur.selectedPath === filePath) return true;
    const ok = await confirmLeave((e) => e.surface === cur.surface && e.key === `aiconfig:${cur.projectId}:${cur.selectedPath}`, { action: "別の設定ファイルを開く前に、" });
    return ok && cur.moves === latestRef.current.moves;
  };

  const openPath = async (filePath: string, line?: number, opts: { skipConfirm?: boolean; silent?: boolean } = {}) => {
    const cur = latestRef.current;
    if (!opts.skipConfirm && !(await mayLeave(filePath))) return;
    const seq = opts.silent ? openSeqRef.current : ++openSeqRef.current;
    if (!opts.silent) {
      setLoadingFile(true);
      clearNotices();
      setSelectedPath(filePath);
      setOpenLine(line);
    }
    const query = cur.worktree ? { worktree: cur.worktree, path: filePath } : { path: filePath };
    let loaded: AiConfigFileContent | null = null;
    let fetchError: string | null = null;
    try {
      loaded = await aiConfigApi("GET /api/projects/:projectId/ai-config/file", { params: { projectId: cur.projectId }, query });
    } catch (e) {
      fetchError = errorMessage(e);
    }
    // 待つ間にほかのファイルを開いた・作業場所を替えたら使わない（静かな読み直しは番号を進めないので、作業場所も比べる）
    if (seq !== openSeqRef.current || cur.moves !== latestRef.current.moves) return;
    if (opts.silent) {
      // 静かな読み直しでは、開いたままの中身と一致していれば画面の状態を触らない
      const now = latestRef.current;
      if (loaded && !now.dirty && now.selectedPath === filePath && now.file?.hash !== loaded.hash) {
        setFile(loaded);
        setDraft(loaded.content);
        void loadSnapshotsRef.current?.(loaded.path);
      }
      return;
    }
    if (fetchError) setError(fetchError);
    if (loaded) {
      setFile(loaded);
      setDraft(loaded.content);
      void loadSnapshotsRef.current?.(loaded.path);
    } else {
      setFile(null);
      setDraft("");
    }
    setLoadingFile(false);
  };

  const actions = useAiConfigActions({
    projectId,
    worktree,
    moves: seen.moves,
    opens: () => openSeqRef.current,
    file,
    loadList,
    openPath,
    onError: setError,
    onClearedFile: () => {
      setFile(null);
      setDraft("");
      setSaveNotice(null);
    },
    onSelectDeleted: async (filePath) => {
      if (!(await mayLeave(filePath))) return false;
      // 読んでいる途中のファイルの答えも使わない
      openSeqRef.current++;
      setLoadingFile(false);
      clearNotices();
      setSelectedPath(filePath);
      setFile(null);
      setDraft("");
      return true;
    },
  });

  useLatestInto((load: (p: string) => Promise<void>) => void (loadSnapshotsRef.current = load), actions.loadSnapshots);
  useLatestInto((reset: () => void) => void (resetHistoryRef.current = reset), actions.resetHistoryState);
  // 作業場所を替えたら、右側の中身を空に戻す（描いている間に ref は読めないので、clearNotices を使わずに直に戻す）
  if (seen.projectId !== projectId || seen.worktree !== worktree) {
    setSeen({ projectId, worktree, moves: seen.moves + 1 });
    setError(null);
    setSyntaxError(null);
    setSaveNotice(null);
    setExternalChanged(false);
    setRevealed(false);
    setLoadingFile(false);
    setSelectedPath(null);
    setOpenLine(undefined);
    setFile(null);
    setDraft("");
    actions.resetHistoryState();
  }

  const cancelPendingReload = () => {
    if (!chatTimerRef.current) return;
    clearTimeout(chatTimerRef.current);
    chatTimerRef.current = null;
  };
  const reloadListEffect = useEffectEvent(() => void loadList());
  useEffect(() => {
    reloadListEffect();
    return () => cancelPendingReload();
  }, [projectId, worktree]);

  usePendingRequest(ctx.request, {
    onReceive: () => ctx.takeRequest?.(),
    apply: (wanted) => {
      if (wanted.kind !== "aiConfigFile") return false;
      void openPath(wanted.path, wanted.line);
      return true;
    },
  });

  const refreshFromOutside = (changedScope: string, changedPath: string | null) => {
    void loadList();
    const cur = latestRef.current;
    if (!cur.file) return;
    if (changedPath === null && changedScope !== cur.file.scope) return;
    if (changedPath && changedPath !== cur.file.path && changedPath !== cur.file.display_path) return;
    if (!cur.dirty) void openPath(cur.file.path, undefined, { skipConfirm: true, silent: true });
    else if (!cur.file.merge_on_save) setExternalChanged(true);
  };

  const scheduleReloadList = () => {
    cancelPendingReload();
    chatTimerRef.current = setTimeout(() => {
      chatTimerRef.current = null;
      void loadList();
    }, 400);
  };

  useServerEvent("ai_config_changed", (e) => {
    if (e.project_id === null || e.project_id === projectId) refreshFromOutside(e.scope, e.path);
  });
  useServerEvent(["chat", "chat_event"], (e) => {
    if (shouldReloadOnChatEvent(projectId, e)) scheduleReloadList();
  });
  useWindowEvent("focus", () => void loadList());

  useEffect(() => {
    setActiveAiConfigView(viewSurface, {
      path: file?.display_path ?? null,
      scope: file?.scope ?? null,
      readCursor: () => cursorRef.current?.() ?? null,
    });
    return () => setActiveAiConfigView(viewSurface, null);
  }, [file?.display_path, file?.scope, viewSurface]);

  const saveContent = async (nextContent: string): Promise<boolean> => {
    const cur = latestRef.current;
    if (!cur.file || cur.file.read_only) return false;
    const syn = validateConfigSyntax(nextContent, cur.file.format);
    if (syn) {
      setSyntaxError(syn);
      return false;
    }
    setSyntaxError(null);
    setSaving(true);
    setError(null);
    const query = cur.worktree ? { worktree: cur.worktree } : {};
    const body = cur.file.merge_on_save
      ? { path: cur.file.path, content: nextContent, base_hash: cur.file.hash, base_content: cur.file.content }
      : { path: cur.file.path, content: nextContent, base_hash: cur.file.hash };
    let res: AiConfigSaveResult | null = null;
    try {
      res = await aiConfigApi("PUT /api/projects/:projectId/ai-config/file", { params: { projectId: cur.projectId }, query, body });
    } catch (e) {
      if (cur.moves === latestRef.current.moves) setError(errorMessage(e));
    }
    setSaving(false);
    if (!res) return false;
    // 保存している間に作業場所を替えた・別のファイルへ移ったなら、いま開いているほうは触らない
    if (cur.moves !== latestRef.current.moves || latestRef.current.file?.path !== cur.file.path) return true;
    const next = afterSave(cur.file, nextContent, valueRef.current?.() ?? latestRef.current.draft, res);
    settleAt(next.file, next.draft);
    if (next.remount) setEditorGen((g) => g + 1);
    setExternalChanged(false);
    setSaveNotice(effectNoticeText(res.effect, res.busy_chats));
    void loadSnapshotsRef.current?.(cur.file.path);
    void loadList();
    return true;
  };

  useAiConfigUnsaved({
    projectId,
    worktree,
    surface,
    file,
    dirty,
    current: () => latestRef.current,
    save: () => saveContent(valueRef.current?.() ?? latestRef.current.draft),
    settleAt,
    onDiscarded: () => setEditorGen((g) => g + 1),
  });

  return {
    worktree, editorGen, list, listVersion, listLoading, selectedPath, openLine, file, draft, dirty, loadingFile, saving,
    error, syntaxError, saveNotice, externalChanged, revealed,
    snapshots: actions.snapshots, activeSnapshot: actions.activeSnapshot, deletedTarget: actions.deletedTarget, restoring: actions.restoring,
    valueRef, cursorRef, setDraft, setRevealed, setActiveSnapshot: actions.setActiveSnapshot, loadList, openPath, saveContent,
    createEntry: actions.createEntry, deleteCurrent: actions.deleteCurrent, viewSnapshot: actions.viewSnapshot,
    openDeletedHistory: actions.openDeletedHistory, restoreActiveSnapshot: actions.restoreActiveSnapshot,
  };
}
