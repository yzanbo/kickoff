// アップロードの途中で新しいチャットをやめたとき: どのウィンドウで始めても・どう終わっても、添付が黙って消えない。
// 2 つのウィンドウは、モジュールを読み直して別々に動かす（localStorage とコアだけが同じ。もう一方のアップロード中のファイルは見えない）
import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { ReturnedDraft } from "@shared/chat/returnedDraft";
import { makeAttachment, makeChat } from "@shared/chat/testing";
import type { Attachment } from "@shared/chat/types";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";

const { local } = installMemoryStorage();

async function twoWindows() {
  const core = { rest: new Map<number, ReturnedDraft>(), turns: new Map<number, Promise<unknown>>() };
  const open = async (here: string) => {
    vi.resetModules();
    const testing = await import("./testing");
    const composer = await import("@/features/composer/ui");
    const panel = await import("@/features/panel/ui");
    const { publishServerEvent } = await import("@/foundation/ui/api/events");
    return { ...testing, ...composer, ...panel, publishServerEvent, ...testing.start({ here, ...core }) };
  };
  const [win, main] = [await open("win"), await open("main")];
  /** コアに残し、どのウィンドウにも知らせる（残すのは 1 回だけ。先に届いたウィンドウが受け取ることがある） */
  const publish = (draft: ReturnedDraft) => {
    core.rest.set(draft.id, draft);
    for (const w of [win, main]) w.publishServerEvent({ type: "returned_draft", draft });
  };
  return { win, main, publish, rest: core.rest };
}
type Side = Awaited<ReturnType<typeof twoWindows>>["win"];

const settled = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
};

/** チャット 5 の入力欄で、手で終わらせるアップロードを始める */
function upload(side: Side) {
  const { promise, resolve, reject } = Promise.withResolvers<Attachment>();
  side.draftFiles(side.chatComposerDraft(5)).add(new File([], "図.png"), () => promise);
  return { ok: () => resolve(makeAttachment("図")), ng: () => reject(new Error("送れません")) };
}

/** そのウィンドウから見える、下書きの添付（下書きがなければ null） */
function seen(side: Side): string[] | null {
  const draft = side.readNewChatDrafts()[0];
  return draft ? side.draftFiles(side.newChatComposerDraft(draft.key)).list().map((f) => f.attachment?.id ?? f.error ?? "途中") : null;
}

/** 保存がいっぱいで、下書きと添付を残せないことにする。空けるときは返り値を呼ぶ */
function fillStorage(): () => void {
  const save = local.setItem.bind(local);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const spy = vi.spyOn(local, "setItem").mockImplementation((key, value) => {
    if (/new-chat-drafts|attachments/.test(key)) throw new Error("QuotaExceededError");
    save(key, value);
  });
  onTestFinished(() => void vi.restoreAllMocks());
  return () => spy.mockRestore();
}

const CUT = "アップロードが途中で切れました。もう一度付けてください";
const cases = (["別", "メイン"] as const).flatMap((where) =>
  ["あり", "なし"].flatMap((tab) =>
    ["", "書きかけ"].flatMap((text) =>
      (
        [
          { end: "すぐ終わる", want: "図" },
          { end: "あとで終わる", want: "図" },
          { end: "失敗する", want: "送れません" },
          { end: "ウィンドウが閉じる", want: CUT },
          { end: "保存がいっぱいで、空く前に終わる", want: "図" },
          { end: "保存がいっぱいで、空いたあとに終わる", want: "図" },
        ] as const
      )
        // メインのウィンドウが閉じるのは、アプリを終えるとき（開き直したときに失敗にする。draftWindows.test.ts）
        .filter(({ end }) => where === "別" || end !== "ウィンドウが閉じる")
        .map(({ end, want }) => ({ where, tab, text, end, want })),
    ),
  ),
);

test.each(cases)("アップロードの途中でやめる: 始めたのは $where / チャットのタブは $tab / 文は「$text 」/ $end", async ({ where, tab, text, end, want }) => {
  local.clear();
  const { win, main, publish, rest } = await twoWindows();
  const side = where === "別" ? win : main;
  if (tab === "あり") side.openTab(side.PANEL, side.chatTab(makeChat(5, { project_id: 7 })));
  if (text) side.chatComposerDraft(5).write({ text });
  const file = upload(side);
  const isFull = end.startsWith("保存がいっぱい");
  const free = isFull ? fillStorage() : () => {};

  publish(main.writtenOnly(["残しました"]));
  await settled();
  if (end === "すぐ終わる" || end === "保存がいっぱいで、空く前に終わる") file.ok();
  await settled();
  main.timers.advance(1_000);
  await settled();

  if (isFull) {
    // 残せない間は、だれも受け取らず、始めたウィンドウが知らせている
    assert.deepEqual([rest.size, side.told.length, seen(main)], [1, 1, null]);
    // 途中の添付は、このウィンドウを開き直すとなくなるので、開いたままにするよう伝える
    if (!end.endsWith("空く前に終わる")) assert.match(side.told[0] ?? "", /このウィンドウを開いたまま/);
    free();
    // 始めたウィンドウで、要らない下書きを消した（もう一方は、その知らせより後に番が来ることがある）
    side.createNewChatDraft("new:x", { projectId: 9 });
    side.discardNewChatDraft("new:x");
    await settled();
    main.timers.advance(1_000);
    await settled();
  }
  if (end === "失敗する") file.ng();
  else if (end === "ウィンドウが閉じる") main.cutUploads(() => true);
  else file.ok();
  await settled();

  assert.deepEqual([seen(main), rest.size, main.readNewChatDrafts().map((d) => d.text)], [[want], 0, [text]]);
  // 下書きのタブは、どちらか 1 つのウィンドウにある
  assert.equal([win, main].flatMap((w) => w.kinds()).filter((kind) => kind === "new").length, 1);
});

test("アップロードの途中の添付は、メインのウィンドウの入力欄でも途中と見え、終わるまで送らせない", async () => {
  local.clear();
  const { win, main, publish } = await twoWindows();
  const file = upload(win);
  publish(main.writtenOnly());
  await settled();
  main.timers.advance(1_000);
  await settled();
  const files = () => main.draftFiles(main.newChatComposerDraft(main.readNewChatDrafts()[0]!.key)).list();
  assert.deepEqual([seen(main), main.hasUploading(files()), main.kinds()], [["途中"], true, ["new"]]);
  file.ok();
  await settled();
  assert.deepEqual([seen(main), main.hasUploading(files())], [["図"], false]);
});
