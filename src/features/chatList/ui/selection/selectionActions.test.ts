import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { removeKeys } from "@/foundation/ui/hooks/useMultiSelect";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { emptyRead, loadKnownChats } from "@/features/chat/ui/testing";
import { selectionActions } from "./selectionActions";

installMemoryStorage();

const PICKED = [1, 2, 3].map((id) => makeChat(id, { unread: true }));

/**
 * 1・2・3 を選んで操作し、最後に選んでいるものを返す。通信だけを差し替え、チャット 2 は断り、チャット 3 を送っている間に 5 を選び足す
 * （answer が false なら、確かめでやめる）
 */
async function selectedAfter(name: "archive" | "seen" | "remove" | "move", { answer = true }: { answer?: boolean } = {}) {
  let selected: readonly number[] = [1, 2, 3];
  await loadKnownChats(PICKED);
  answerConfirm(answer ? false : null);
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return Promise.resolve(emptyRead(url));
    if (/chats\/3\b/.test(url)) selected = [...selected, 5];
    return Promise.resolve(/chats\/2\b/.test(url) ? Response.json({ error: "作業中です" }, { status: 409 }) : Response.json({ ...makeChat(1), trash_id: "1" }));
  });
  const actions = selectionActions(PICKED, [makeGroup(4)], (ids) => (selected = removeKeys(selected, new Set(ids))));
  await (name === "move" ? actions.move(4) : actions[name]());
  return selected;
}

test("selectionActions: どの操作も、済んだものだけを選んだものから外す（断られたものと、送っている間に選び足したものは残す）", async () => {
  for (const name of ["archive", "seen", "remove", "move"] as const) assert.deepEqual(await selectedAfter(name), [2, 5], name);
});

test("selectionActions: 確かめでやめたら、選んだまま残す", async () => {
  for (const name of ["archive", "remove"] as const) assert.deepEqual(await selectedAfter(name, { answer: false }), [1, 2, 3], name);
});
