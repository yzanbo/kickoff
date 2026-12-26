import { expect, test, vi } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import { chatDrafts, forgetChatDrafts, useDraftedChatIds } from "@/features/chat/ui";
import { useDraftFiles } from "@/features/composer/ui";
import { storedIds } from "@/foundation/ui/storage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { storage } from "./storage";
import { tellDraftOf, tellDraftOwner } from "./tellDraft";

test("サブエージェントへの入力欄の添付は、文を打っても・裏に回して戻しても消えず、ほかのサブエージェントの欄には出ない", async () => {
  installMemoryStorage();
  const draft = tellDraftOf(1, "a");
  draft.write({ attachments: [makeAttachment("f")] });
  let shown: string[] = [];
  function Part({ tell }: { tell: (ids: string[]) => void }) {
    tell(useDraftFiles(draft).attachments.map((x) => x.id));
    return null;
  }
  const m = await mount(() => <Part tell={(ids) => (shown = ids)} />);
  await run(() => draft.write({ text: "打った文" }));
  expect(shown).toEqual(["f"]);
  await m.toBack();
  await m.toFront();
  expect({ shown, saved: tellDraftOf(1, "a").read().attachments.length, other: tellDraftOf(1, "b").read().attachments.length }).toEqual({ shown: ["f"], saved: 1, other: 0 });
});

test("チャットを消したら、そのチャットのサブエージェントへの文と添付をすべて消し、ほかのチャットの分は残す。書きかけのあるチャットには数えない", async () => {
  installMemoryStorage();
  useTestContributions([chatDrafts.item(tellDraftOwner)]);
  tellDraftOf(1, "a").write({ text: "文" });
  tellDraftOf(1, "b:c").write({ attachments: [makeAttachment("f")] });
  tellDraftOf(12, "a").write({ text: "ほか" });
  let marked = -1;
  function Part({ tell }: { tell: (n: number) => void }) {
    tell(useDraftedChatIds().size);
    return null;
  }
  await mount(() => <Part tell={(n) => (marked = n)} />);
  await run(() => forgetChatDrafts(1));
  const { tellDraft, tellAttachments } = storage.settings;
  expect({ left: [...storedIds(tellDraft), ...storedIds(tellAttachments)], marked }).toEqual({ left: ["12:a"], marked: 0 });
});

test("添付のアップロードの途中でチャットを消したら、終わっても残さない（ほかのチャットの分は残す）", async () => {
  installMemoryStorage();
  useTestContributions([chatDrafts.item(tellDraftOwner)]);
  const uploads: ((r: Response) => void)[] = [];
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => uploads.push(resolve)));
  const files = new Map<number, ReturnType<typeof useDraftFiles>>();
  function Part({ chatId, tell }: { chatId: number; tell: (f: ReturnType<typeof useDraftFiles>) => void }) {
    tell(useDraftFiles(tellDraftOf(chatId, "up")));
    return null;
  }
  await mount(() => [1, 2].map((id) => <Part key={id} chatId={id} tell={(f) => files.set(id, f)} />));
  for (const id of [1, 2]) await run(() => files.get(id)!.addFiles([new File(["x"], "f.txt")]));
  await vi.waitFor(() => expect(uploads).toHaveLength(2));
  await run(() => forgetChatDrafts(1));
  const saved = (id: number) => tellDraftOf(id, "up").read().attachments.length;
  for (const done of uploads) await run(() => done(Response.json([makeAttachment("f")], { status: 201 })));
  await vi.waitFor(() => expect(saved(2)).toBe(1));
  expect(saved(1)).toBe(0);
});
