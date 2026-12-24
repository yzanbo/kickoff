import { useEffect, useSyncExternalStore } from "react";
import type { ReviewPart } from "@shared/tasks/reviews";
import type { NewStepBody } from "@shared/tasks/types";
import { useOptionalSetting, useSetting } from "@/foundation/ui/hooks/useSetting";
import { clearStoredIds, readSetting, subscribeSetting, writeSetting } from "@/foundation/ui/storage";
import { createSignal } from "@/foundation/ui/store";
import { storage } from "@/features/tasks/ui/storage";

/** current = 実装のリストがまだないとき（足すと「実装 1」ができる） */
export type StepDraftTarget = `list:${number}` | "current";
type AddDraftField = StepDraftTarget | `review:${number}:${ReviewPart | "all"}`;

export const listDraftTarget = (listId: number): StepDraftTarget => `list:${listId}`;

/** リストの欄ではそのリストの完了条件の行の上に入る */
export function stepDraftBody(target: StepDraftTarget, text: string): NewStepBody {
  return target === "current" ? { text, list_kind: "impl" } : { text, list_id: Number(target.slice("list:".length)) };
}

const taskDraftPrefix = (projectId: number, number: number): string => `${projectId}:${number}:`;
const addDraftKey = (projectId: number, number: number, field: AddDraftField): string => taskDraftPrefix(projectId, number) + field;
const draftProjectOf = (key: string): string => key.split(":")[0]!;
const draftOwnerOf = (key: string): string => key.split(":").slice(0, 2).join(":") + ":";
const settingOf = storage.settings.addDraft;
const inFlight = new Map<string, Promise<boolean>>();
const changed = createSignal();

type Draft = ReturnType<typeof settingOf>["initial"];
interface DraftWrite {
  value: Draft;
  result: Promise<boolean>;
  failed: boolean;
}

/** 応答を待つ間も入力欄の値とカーソルを保ち、保存できなかった文も同じウィンドウに残す。 */
const draftWrites = new Map<string, DraftWrite>();
const taskDraftOwners = new Map<string, { revision: symbol; removed: boolean }>();
const removedProjects = new Set<string>();

const canWrite = (key: string): boolean => !taskDraftOwners.get(draftOwnerOf(key))?.removed && !removedProjects.has(draftProjectOf(key));

export function taskDraftsAllowed(projectId: number, number: number): boolean {
  return canWrite(addDraftKey(projectId, number, "current"));
}

export function taskDraftRemoval(projectId: number, number: number): symbol | undefined {
  return taskDraftOwners.get(taskDraftPrefix(projectId, number))?.revision;
}

/** 一覧の再取得や遅い操作の応答では開け直さず、削除の後に取得した詳細だけを使う。 */
export function allowTaskDrafts(projectId: number, number: number, beforeLoad: symbol | undefined): boolean {
  if (removedProjects.has(String(projectId)) || taskDraftRemoval(projectId, number) !== beforeLoad) return false;
  if (beforeLoad) taskDraftOwners.set(taskDraftPrefix(projectId, number), { revision: beforeLoad, removed: false });
  return true;
}

export function allowProjectDrafts(projectId: number): void {
  removedProjects.delete(String(projectId));
}

/** ネットワークを待つロックとは分け、保存値を判断して書き換える間だけ同じプロジェクトの処理をそろえる。 */
function withDraftStorage<T>(project: number | string, run: () => T): Promise<T> {
  const locks = navigator.locks;
  return locks ? locks.request(`kickoff:tasks:add-draft-storage:${project}`, async () => run()) : Promise.resolve().then(run);
}

export function writeAddDraft(key: string, text: string): Promise<boolean> {
  if (!canWrite(key)) return Promise.resolve(false);
  const value = text ? { text, revision: crypto.randomUUID() } : null;
  const result: Promise<boolean> = Promise.resolve().then(() => withDraftStorage(draftProjectOf(key), () => {
    if (!canWrite(key) || draftWrites.get(key)?.result !== result) return false;
    const setting = settingOf(key);
    writeSetting(setting, value);
    return readSetting(setting)?.revision === value?.revision;
  })).catch(() => false).then((saved) => {
    const current = draftWrites.get(key);
    if (current?.result === result) {
      if (saved) draftWrites.delete(key);
      else draftWrites.set(key, { ...current, failed: true });
      changed.emit();
    }
    return saved;
  });
  draftWrites.set(key, { value, result, failed: false });
  changed.emit();
  return result;
}

export function submitAddDraft(key: string, revision: string | null, send: (text: string) => Promise<boolean>): Promise<boolean> {
  const active = inFlight.get(key);
  if (active) return active;
  if (revision === null || !canWrite(key)) return Promise.resolve(false);
  const setting = settingOf(key);
  const project = draftProjectOf(key);

  const sendCurrent = async () => {
    const pending = draftWrites.get(key);
    if (pending && (pending.value?.revision !== revision || !(await pending.result))) return false;
    const text = await withDraftStorage(project, () => {
      const saved = readSetting(setting);
      // 画面がまだ共有先の新しい値を描いていなければ、見えていない文を送らない。
      return saved?.revision === revision && canWrite(key) && !draftWrites.has(key) ? saved.text.trim() : "";
    });
    if (!text) return false;
    if (!(await send(text))) return false;
    // 閉じたウィンドウでは応答を処理できないので、保存は成功を確認してから消す。
    await withDraftStorage(project, () => {
      if (readSetting(setting)?.revision === revision) writeSetting(setting, null);
    });
    return true;
  };
  const locks = navigator.locks;
  const request: Promise<boolean> = locks
    ? locks.request(setting.key, { ifAvailable: true }, (lock) => (lock ? sendCurrent() : false))
    : Promise.resolve().then(sendCurrent);
  const result = request.catch(() => false).finally(() => {
    inFlight.delete(key);
    changed.emit();
  });
  inFlight.set(key, result);
  changed.emit();
  return result;
}

export function useAddDraft(projectId: number, number: number, field: AddDraftField) {
  const key = addDraftKey(projectId, number, field);
  const setting = settingOf(key);
  const saved = useSyncExternalStore((listener) => {
    const offSetting = subscribeSetting(setting, listener);
    const offDraft = changed.subscribe(listener);
    return () => { offSetting(); offDraft(); };
  }, () => readSetting(setting));
  const pending = useSyncExternalStore(changed.subscribe, () => draftWrites.get(key));
  const value = pending ? pending.value : saved;
  const saving = useSyncExternalStore(changed.subscribe, () => inFlight.has(key));
  return {
    draft: value?.text ?? "",
    setDraft: (text: string) => { void writeAddDraft(key, text); },
    saveFailed: pending?.failed ?? false,
    saving,
    submit: (send: (text: string) => Promise<boolean>) => submitAddDraft(key, value?.revision ?? null, send),
  };
}

function forgetDrafts(projectId: number, prefix: string): Promise<void> {
  const owned = (key: string) => key.startsWith(prefix);
  for (const key of draftWrites.keys()) if (owned(key)) draftWrites.delete(key);
  changed.emit();
  return withDraftStorage(projectId, () => clearStoredIds(settingOf, owned));
}

export function forgetTaskDrafts(projectId: number, number: number): Promise<void> {
  const prefix = taskDraftPrefix(projectId, number);
  taskDraftOwners.set(prefix, { revision: Symbol(), removed: true });
  return forgetDrafts(projectId, prefix);
}

export function forgetProjectDrafts(projectId: number): Promise<void> {
  removedProjects.add(String(projectId));
  const prefix = `${projectId}:`;
  for (const task of taskDraftOwners.keys()) if (task.startsWith(prefix)) taskDraftOwners.delete(task);
  return forgetDrafts(projectId, prefix);
}

export async function moveCurrentDraft(projectId: number, number: number, target: `list:${number}`, signal?: AbortSignal): Promise<void> {
  const fromKey = addDraftKey(projectId, number, "current");
  const toKey = addDraftKey(projectId, number, target);
  const from = settingOf(fromKey);
  const to = settingOf(toKey);
  const move = () => {
    if (signal?.aborted || !canWrite(fromKey) || draftWrites.has(fromKey) || draftWrites.has(toKey)) return;
    const draft = readSetting(from);
    if (draft === null || readSetting(to) !== null) return;
    writeSetting(to, draft);
    // 保存に失敗しても元の文は残す。途中で書き直した文も消さない。
    if (readSetting(to)?.revision === draft.revision && readSetting(from)?.revision === draft.revision) writeSetting(from, null);
  };
  const locks = navigator.locks;
  if (locks) {
    // 送信が終わるまで待つ。複数の画面で動いても、ロックを取る順はそろえる。
    await locks.request(from.key, { signal }, () => locks.request(to.key, { signal }, () => withDraftStorage(projectId, move)));
    return;
  }
  while (inFlight.has(fromKey) || inFlight.has(toKey)) {
    if (signal?.aborted) return;
    await Promise.all([inFlight.get(fromKey), inFlight.get(toKey)]);
  }
  await withDraftStorage(projectId, move);
}

export function useMoveCurrentDraft(projectId: number, number: number, target: `list:${number}` | null): boolean {
  const fromKey = addDraftKey(projectId, number, "current");
  const toKey = target === null ? null : addDraftKey(projectId, number, target);
  const [from] = useSetting(settingOf(fromKey));
  const [to] = useOptionalSetting(toKey === null ? undefined : settingOf(toKey), null);
  const fromWrite = useSyncExternalStore(changed.subscribe, () => draftWrites.get(fromKey));
  const toWrite = useSyncExternalStore(changed.subscribe, () => toKey === null ? undefined : draftWrites.get(toKey));
  useEffect(() => {
    if (target === null || from === null || to !== null || fromWrite || toWrite) return;
    const waiting = new AbortController();
    void moveCurrentDraft(projectId, number, target, waiting.signal).catch((error: unknown) => {
      if (!waiting.signal.aborted) console.warn("ステップの書きかけを移せませんでした", error);
    });
    return () => waiting.abort();
  }, [projectId, number, target, from, to, fromWrite, toWrite]);
  return target !== null && fromWrite !== undefined;
}
