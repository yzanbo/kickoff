import assert from "node:assert/strict";
import type { MouseEvent } from "react";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { settle } from "@shared/foundation/testing/async";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { elementsOf } from "@/foundation/ui/testing/elements";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatsApi, confirmArchiveChats } from "@/features/chat/ui";
import { ArchiveAllButton } from "./ArchiveAllButton";

installMemoryStorage();

const ARCHIVED = makeChat(9, { archived_at: "2026-12-01T00:00:00Z" });

/** アーカイブの API を偽物にし、受けたチャットの ID を順に返す（busy は作業中として断る） */
function fakeArchive(busy: readonly number[] = []): number[] {
  const sent: number[] = [];
  const spy = vi.spyOn(chatsApi, "archiveChat").mockImplementation(async (id) => {
    sent.push(id);
    if (busy.includes(id)) throw new Error("作業中です");
    return makeChat(id);
  });
  onTestFinished(() => spy.mockRestore());
  return sent;
}

/** ボタンを押し、アーカイブし終えるまで待つ */
async function press(chats: readonly Chat[]) {
  const [button] = elementsOf(ArchiveAllButton({ chats }), IconButton);
  button.props.onClick?.({} as MouseEvent<HTMLButtonElement>);
  await settle();
}

test("既読をすべてアーカイブ: アーカイブの確かめを切っていても聞く（やめたら、何もしない）", async () => {
  const sent = fakeArchive();
  // 1 件のアーカイブで「次からは確かめない」をチェックして、確かめを切る
  answerConfirm({ ok: true, checked: true });
  await confirmArchiveChats(makeChat(1));
  const asked = answerConfirm(null);
  await press([makeChat(2), makeChat(3), ARCHIVED]);
  assert.deepEqual(asked.map((r) => r.title), ["2 件のチャットをアーカイブしますか？"]);
  assert.deepEqual(sent, [1]);
});

test("既読をすべてアーカイブ: 断られたものは、どのチャットがなぜ断られたかをまとめて知らせる", async () => {
  const sent = fakeArchive([1, 3]);
  const asked = answerConfirm(true);
  await press([1, 2, 3].map((id) => makeChat(id, { title: `チャット${id}` })));
  assert.deepEqual(sent, [1, 2, 3]);
  assert.deepEqual([asked.at(-1)?.title, asked.at(-1)?.message], ["2 件はアーカイブできませんでした", "「チャット1」: 作業中です\n「チャット3」: 作業中です"]);
});

test("既読をすべてアーカイブ: アーカイブできるものがなければ、ボタンを出さない", () => {
  assert.equal(ArchiveAllButton({ chats: [ARCHIVED] }), null);
});
