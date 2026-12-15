// AI の設定タブの状態と操作の hook（一覧・開く・保存・SSE・未保存登録・AI 画面説明）
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AiConfigFileContent, AiConfigList as AiConfigListData, AiConfigSaveResult } from "@shared/aiConfig/types";
import { errorMessage } from "@shared/foundation/errors";
import type { EditorCursor } from "@/features/userView/ui";
import type { ProjectViewContext } from "@/features/projects/ui";
import { onServerEvent } from "@/foundation/ui/api/events";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { confirmLeave, notifyUnsavedChange, registerUnsaved, useUnsavedSurface } from "@/foundation/ui/document/unsaved";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { effectNoticeText, setActiveAiConfigView } from "./aiConfigModel";
import { aiConfigApi } from "./api";
import { useAiConfigActions } from "./useAiConfigActions";
import { validateConfigSyntax, type SyntaxErrorInfo } from "./validateSyntax";

function nextSavedFile(prev: AiConfigFileContent | null, res: AiConfigSaveResult): AiConfigFileContent | null {
  if (!prev) return prev;
  return { ...prev, content: res.content, hash: res.hash, is_empty_skill: prev.path.endsWith("/SKILL.md") && res.content.trim().length === 0 };
}

export function useAiConfigPane(ctx: ProjectViewContext) {
  const projectId = ctx.project.id;
  const workplace = useWorkplace(projectId, ctx.worktree);
  const worktree = workplace.worktree;
  const viewSurface =
    ctx.place === "toolPanel"
      ? `side-${projectId}`
      : ctx.place === "chatSide" && ctx.chatId !== undefined
        ? `chat-${ctx.chatId}`
        : `project-${projectId}`;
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

  const valueRef = useRef<(() => string) | null>(null);
  const cursorRef = useRef<(() => EditorCursor | null) | null>(null);
  const loadSnapshotsRef = useRef<((p: string) => Promise<void>) | null>(null);
  const resetHistoryRef = useRef<(() => void) | null>(null);
  const openSeqRef = useRef(0);

  const dirty = file !== null && !file.read_only && draft !== file.content;
  const latest = useLatest({ projectId, worktree, file, draft, dirty, selectedPath, surface });

  const loadList = async () => {
    const cur = latest.current;
    const req = workdirInput({ projectId: cur.projectId, worktree: cur.worktree });
    setListLoading(true);
    try {
      const data = await aiConfigApi("GET /api/projects/:projectId/ai-config/list", req);
      setList(data);
      setListVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
    setListLoading(false);
  };

  const openPath = async (filePath: string, line?: number, opts: { skipConfirm?: boolean; silent?: boolean } = {}) => {
    const cur = latest.current;
    if (!opts.skipConfirm && cur.dirty && cur.selectedPath !== filePath) {
      const ok = await confirmLeave((e) => e.surface === cur.surface && e.key === `aiconfig:${cur.projectId}:${cur.selectedPath}`, {
        action: "別の設定ファイルを開く前に、",
      });
      if (!ok) return;
    }
    const seq = opts.silent ? openSeqRef.current : ++openSeqRef.current;
    if (!opts.silent) {
      setLoadingFile(true);
      setError(null);
      setSyntaxError(null);
      setSaveNotice(null);
      setExternalChanged(false);
      resetHistoryRef.current?.();
      setRevealed(false);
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
    if (seq !== openSeqRef.current) return;
    if (opts.silent) {
      // 静かな読み直しでは、開いたままの中身と一致していれば画面の状態を触らない
      const now = latest.current;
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
    file,
    loadList,
    openPath,
    onError: setError,
    onClearedFile: () => {
      setFile(null);
      setDraft("");
      setSaveNotice(null);
    },
    onSelectDeleted: (filePath) => {
      setSelectedPath(filePath);
      setFile(null);
      setDraft("");
      setRevealed(false);
    },
  });

  useEffect(() => {
    loadSnapshotsRef.current = actions.loadSnapshots;
    resetHistoryRef.current = actions.resetHistoryState;
  }, [actions.loadSnapshots, actions.resetHistoryState]);

  const reloadListEffect = useEffectEvent(() => void loadList());
  useEffect(() => {
    reloadListEffect();
  }, [projectId, worktree]);

  usePendingRequest(ctx.request, {
    onReceive: () => ctx.takeRequest?.(),
    apply: (wanted) => {
      if (wanted.kind !== "aiConfigFile") return false;
      void openPath(wanted.path, wanted.line);
      return true;
    },
  });

  const refreshFromOutside = useEffectEvent((changedScope: string, changedPath: string | null) => {
    void loadList();
    const cur = latest.current;
    if (!cur.file) return;
    if (changedPath === null && changedScope !== cur.file.scope) return;
    if (changedPath && changedPath !== cur.file.path && changedPath !== cur.file.display_path) return;
    if (!cur.dirty) void openPath(cur.file.path, undefined, { skipConfirm: true, silent: true });
    else if (!cur.file.merge_on_save) setExternalChanged(true);
  });

  useEffect(() => {
    const offConfig = onServerEvent("ai_config_changed", (e) => {
      if (e.project_id !== null && e.project_id !== projectId) return;
      refreshFromOutside(e.scope, e.path);
    });
    const offChat = onServerEvent(["chat", "chat_event"], () => reloadListEffect());
    const onFocus = () => reloadListEffect();
    window.addEventListener("focus", onFocus);
    return () => {
      offConfig();
      offChat();
      window.removeEventListener("focus", onFocus);
    };
  }, [projectId]);

  useEffect(() => {
    setActiveAiConfigView(viewSurface, {
      path: file?.display_path ?? null,
      scope: file?.scope ?? null,
      readCursor: () => cursorRef.current?.() ?? null,
    });
    return () => setActiveAiConfigView(viewSurface, null);
  }, [file?.display_path, file?.scope, viewSurface]);

  const saveContent = async (nextContent: string): Promise<boolean> => {
    const cur = latest.current;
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
      setError(errorMessage(e));
    }
    setSaving(false);
    if (!res) return false;
    setFile((prev) => nextSavedFile(prev, res));
    setDraft(res.content);
    setExternalChanged(false);
    setSaveNotice(effectNoticeText(res.effect, res.busy_chats));
    void loadSnapshotsRef.current?.(cur.file.path);
    void loadList();
    return true;
  };

  const saveCurrentEffect = useEffectEvent(() => saveContent(valueRef.current?.() ?? latest.current.draft));

  useEffect(() => {
    if (!file || file.read_only) return;
    const key = `aiconfig:${projectId}:${file.path}`;
    const wpRoot = file.scope === "project" ? workplaceKey({ projectId, worktree }) : null;
    return registerUnsaved({
      key,
      surface,
      title: file.display_path,
      dirty: () => latest.current.dirty,
      save: () => saveCurrentEffect(),
      discard: () => {
        if (latest.current.file) setDraft(latest.current.file.content);
      },
      ...(wpRoot ? { file: { root: wpRoot, path: file.path } } : {}),
    });
  }, [file, latest, projectId, surface, worktree]);

  useEffect(() => {
    notifyUnsavedChange();
  }, [dirty]);

  return {
    list, listVersion, listLoading, selectedPath, openLine, file, draft, dirty, loadingFile, saving,
    error, syntaxError, saveNotice, externalChanged, revealed,
    snapshots: actions.snapshots,
    activeSnapshot: actions.activeSnapshot,
    deletedTarget: actions.deletedTarget,
    restoring: actions.restoring,
    valueRef, cursorRef,
    setDraft, setRevealed,
    setActiveSnapshot: actions.setActiveSnapshot,
    loadList, openPath, saveContent,
    createEntry: actions.createEntry,
    deleteCurrent: actions.deleteCurrent,
    viewSnapshot: actions.viewSnapshot,
    openDeletedHistory: actions.openDeletedHistory,
    restoreActiveSnapshot: actions.restoreActiveSnapshot,
  };
}
