import { useEffect, useSyncExternalStore } from "react";
import type { ReviewPart } from "@shared/tasks/reviews";
import type { NewStepBody } from "@shared/tasks/types";
import { useOptionalSetting, useSetting } from "@/foundation/ui/hooks/useSetting";
import { clearStoredIds, readSetting, writeSetting } from "@/foundation/ui/storage";
import { createSignal } from "@/foundation/ui/store";
import { storage } from "@/features/tasks/ui/storage";

/** リストがまだなければ current へ足すと最初のリストができる */
export type StepDraftTarget = `list:${number}` | "current";
type AddDraftField = StepDraftTarget | `review:${number}:${ReviewPart | "all"}`;

export const listDraftTarget = (listId: number): StepDraftTarget => `list:${listId}`;

/** リストの欄ではそのリストの完了条件の行の上に入る */
export function stepDraftBody(target: StepDraftTarget, text: string): NewStepBody {
  return target === "current" ? { text } : { text, list_id: Number(target.slice("list:".length)) };
}

const taskDraftPrefix = (projectId: number, number: number): string => `${projectId}:${number}:`;
const addDraftKey = (projectId: number, number: number, field: AddDraftField): string => taskDraftPrefix(projectId, number) + field;
const settingOf = storage.settings.addDraft;
const inFlight = new Map<string, Promise<boolean>>();
const changed = createSignal();

export function submitAddDraft(key: string, send: (text: string) => Promise<boolean>): Promise<boolean> {
  const active = inFlight.get(key);
  if (active) return active;

  const setting = settingOf(key);
  const draft = readSetting(setting);
  const text = draft?.text.trim();
  if (!draft || !text) return Promise.resolve(false);

  const sendCurrent = async () => {
    // ロックを取る間に別の文に変わったら、元の操作で送らない。
    if (readSetting(setting)?.revision !== draft.revision) return false;
    if (!(await send(text))) return false;
    // 閉じたウィンドウでは応答を処理できないので、保存は成功を確認してから消す。
    if (readSetting(setting)?.revision === draft.revision) writeSetting(setting, null);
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
  const [value, setValue] = useSetting(settingOf(key));
  const saving = useSyncExternalStore(changed.subscribe, () => inFlight.has(key));
  return {
    draft: value?.text ?? "",
    setDraft: (text: string) => setValue(text ? { text, revision: crypto.randomUUID() } : null),
    saving,
    submit: (send: (text: string) => Promise<boolean>) => submitAddDraft(key, send),
  };
}

export function forgetTaskDrafts(projectId: number, number: number): void {
  const prefix = taskDraftPrefix(projectId, number);
  clearStoredIds(settingOf, (key) => key.startsWith(prefix));
}

export async function moveCurrentDraft(projectId: number, number: number, target: `list:${number}`, signal?: AbortSignal): Promise<void> {
  const fromKey = addDraftKey(projectId, number, "current");
  const toKey = addDraftKey(projectId, number, target);
  const from = settingOf(fromKey);
  const to = settingOf(toKey);
  const move = () => {
    if (signal?.aborted) return;
    const draft = readSetting(from);
    if (draft === null || readSetting(to) !== null) return;
    writeSetting(to, draft);
    // 保存に失敗しても元の文は残す。途中で書き直した文も消さない。
    if (readSetting(to)?.revision === draft.revision && readSetting(from)?.revision === draft.revision) writeSetting(from, null);
  };
  const locks = navigator.locks;
  if (locks) {
    // 送信が終わるまで待つ。複数の画面で動いても、ロックを取る順はそろえる。
    await locks.request(from.key, { signal }, () => locks.request(to.key, { signal }, move));
    return;
  }
  while (inFlight.has(fromKey) || inFlight.has(toKey)) {
    if (signal?.aborted) return;
    await Promise.all([inFlight.get(fromKey), inFlight.get(toKey)]);
  }
  move();
}

export function useMoveCurrentDraft(projectId: number, number: number, target: `list:${number}` | null): void {
  const [from] = useSetting(settingOf(addDraftKey(projectId, number, "current")));
  const [to] = useOptionalSetting(target === null ? undefined : settingOf(addDraftKey(projectId, number, target)), null);
  useEffect(() => {
    if (target === null || from === null || to !== null) return;
    const waiting = new AbortController();
    void moveCurrentDraft(projectId, number, target, waiting.signal).catch((error: unknown) => {
      if (!waiting.signal.aborted) console.warn("ステップの書きかけを移せませんでした", error);
    });
    return () => waiting.abort();
  }, [projectId, number, target, from, to]);
}
