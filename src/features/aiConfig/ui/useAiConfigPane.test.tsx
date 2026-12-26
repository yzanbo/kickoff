import { expect, onTestFinished, test, vi } from "vitest";
import type { AiConfigEntry, AiConfigSnapshotContent } from "@shared/aiConfig/types";
import { makeProject } from "@shared/projects/testing";
import type { ProjectViewContext } from "@/features/projects/ui";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { useAiConfigPane } from "./useAiConfigPane";

type Pane = ReturnType<typeof useAiConfigPane>;
const PROJECT = makeProject(9006);

function Part({ worktree, tell }: { worktree: string | null; tell: (p: Pane) => void }) {
  tell(useAiConfigPane({ project: PROJECT, place: "toolPanel", view: "aiConfig", worktree, setWorktree: () => {}, stale: false } as ProjectViewContext));
  return null;
}

async function open() {
  onTestFinished(swapContributions([]));
  const lists: string[] = [];
  // ファイルの答えは、テストが返すまで待たせる
  const files: { url: string; answer: (content: string) => Promise<void> }[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    const at = url.searchParams.get("worktree") ?? "本体";
    if (url.pathname.endsWith("/list")) {
      lists.push(at);
      return Response.json({ sections: [], worktree: null, is_common: false, busy_chats: 0 });
    }
    if (url.pathname.endsWith("/snapshots")) return Response.json({ snapshots: [] });
    return new Promise<Response>((resolve) => {
      const path = url.searchParams.get("path") ?? "";
      files.push({
        url: `${at}:${path}`,
        answer: (content) => run(() => resolve(Response.json({ path, display_path: path, real_path: path, scope: "project", format: "text", content, hash: content, read_only: false, merge_on_save: false, notices: [], shared_with: [], linked_by: [], symlink: null }))),
      });
    });
  });
  const at = { pane: undefined as unknown as Pane, worktree: null as string | null };
  const m = await mount(() => <Part worktree={at.worktree} tell={(p) => (at.pane = p)} />);
  const move = async (worktree: string | null) => {
    at.worktree = worktree;
    await m.draw();
  };
  const shown = () => ({ path: at.pane.selectedPath, content: at.pane.file?.content ?? null, draft: at.pane.draft, loading: at.pane.loadingFile });
  return { at, m, lists, files, move, shown };
}
const EMPTY = { path: null, content: null, draft: "", loading: false };

test("作業場所を替えたら、一覧を読み直し、右側の中身（選んだファイル・下書き・知らせ・履歴）を空に戻す", async () => {
  const { at, files, lists, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("中身");
  await run(() => {
    at.pane.setDraft("書きかけ");
    at.pane.setRevealed(true);
  });
  expect(shown()).toEqual({ path: "a.md", content: "中身", draft: "書きかけ", loading: false });
  await move("/w/b");
  expect({ ...shown(), revealed: at.pane.revealed, dirty: at.pane.dirty }).toEqual({ ...EMPTY, revealed: false, dirty: false });
  expect(lists).toEqual(["本体", "/w/b"]);
});

test("作業場所を替えたあとに届いた、前の作業場所の答えは使わない（行って戻っても）", async () => {
  const { at, files, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await move("/w/b");
  await files[0].answer("本体の中身");
  expect(shown()).toEqual(EMPTY);
  await run(() => void at.pane.openPath("a.md"));
  await move(null);
  await move("/w/b");
  await files[1].answer("前に頼んだ中身");
  expect(shown()).toEqual(EMPTY);
});

test("外から変わった知らせの静かな読み直しも、作業場所を替えたら捨てる", async () => {
  const { at, files, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("前");
  await run(() => publishServerEvent({ type: "ai_config_changed", project_id: PROJECT.id, scope: "project", path: "a.md" }));
  expect(files).toHaveLength(2);
  await move("/w/b");
  await run(() => void at.pane.openPath("a.md"));
  await files[2].answer("b の中身");
  await files[1].answer("本体の新しい中身");
  expect(shown()).toMatchObject({ content: "b の中身", draft: "b の中身" });
});

test("読んでいる途中で裏へ回して戻しても、読み込み中のまま止まらず、開いたファイルが出る", async () => {
  const { at, files, m, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await m.toBack();
  await m.toFront();
  await files[0].answer("中身");
  expect(shown()).toMatchObject({ path: "a.md", content: "中身", loading: false });
});

const SNAPSHOT: AiConfigSnapshotContent = { meta: { id: "1", saved_at: "2026-01-01T00:00:00.000Z", initial: false, deleted: false, size: 1, dir_files: null, unrestorable_files: [] }, content: "本体の前の中身" };
const ENTRY = { path: "a.md", display_path: "a.md", format: "text", scope: "project", create_warnings: [], create_folder_template: null } as unknown as AiConfigEntry;

/** 本体の a.md を開き、前の中身を見て（復元は、見ているときだけ頼める）、その間の頼みの答えを待たせる。確かめには「はい」で答える（asked = 答える前にすること） */
async function openThenAsk(ask: (p: Pane) => Promise<unknown>, asked: (t: Awaited<ReturnType<typeof open>>) => Promise<void> = async () => {}) {
  const t = await open();
  await run(() => void t.at.pane.openPath("a.md"));
  await t.files[0].answer("本体の中身");
  await run(() => t.at.pane.setActiveSnapshot(SNAPSHOT));
  let reply!: (r: Response) => void;
  const real = globalThis.fetch;
  const hold = () => vi.stubGlobal("fetch", () => new Promise<Response>((r) => (reply = r)));
  setAskHost((req) => {
    if (req.kind !== "confirm") return;
    vi.stubGlobal("fetch", real);
    void asked(t).then(() => (hold(), req.resolve(true, [], "")));
  });
  onTestFinished(() => setAskHost(undefined));
  hold();
  let done: Promise<unknown> = Promise.resolve();
  await run(() => {
    done = ask(t.at.pane);
  });
  await vi.waitFor(() => expect(reply).toBeDefined());
  vi.stubGlobal("fetch", real);
  const answer = (r: Response) =>
    run(async () => {
      reply(r);
      await done;
    });
  return { ...t, answer };
}

/** 本体で a.md を開いて頼み（ask）、答えの前に /w/b へ替えて同じ a.md を開いてから、前の答えを返す */
async function answerAfterMove(ask: (p: Pane) => Promise<unknown>, answer: () => Response) {
  const t = await openThenAsk(ask);
  await t.move("/w/b");
  await run(() => void t.at.pane.openPath("a.md"));
  await t.files[1].answer("b の中身");
  await t.answer(answer());
  const { snapshots, activeSnapshot, error, saveNotice } = t.at.pane;
  return { ...t.shown(), snapshots, activeSnapshot, error, saveNotice, opened: t.files.length };
}
const KEPT = { path: "a.md", content: "b の中身", draft: "b の中身", loading: false, snapshots: [], activeSnapshot: null, error: null, saveNotice: null, opened: 2 };
const failed = () => Response.json({ error: "失敗しました" }, { status: 500 });

test.each<[string, (p: Pane) => Promise<unknown>, () => Response]>([
  ["保存", (p) => p.saveContent("本体に保存"), () => Response.json({ hash: "x", content: "本体に保存", effect: "next_chat", busy_chats: 0 })],
  ["保存の失敗", (p) => p.saveContent("本体に保存"), failed],
  ["前の中身", (p) => p.viewSnapshot("a.md", "1"), () => Response.json(SNAPSHOT)],
  ["前の中身の失敗", (p) => p.viewSnapshot("a.md", "1"), failed],
  ["消したファイルの履歴", (p) => p.openDeletedHistory(ENTRY), () => Response.json({ snapshots: [SNAPSHOT.meta] })],
  ["作成", (p) => p.createEntry(ENTRY), () => Response.json({ path: "new.md" }, { status: 201 })],
  ["作成の失敗", (p) => p.createEntry(ENTRY), failed],
  ["削除", (p) => p.deleteCurrent(), () => Response.json({ kind: "file" })],
  ["削除の失敗", (p) => p.deleteCurrent(), failed],
  ["復元", (p) => p.restoreActiveSnapshot(), () => Response.json({ path: "a.md" })],
  ["復元の失敗", (p) => p.restoreActiveSnapshot(), failed],
])("作業場所を替える前に頼んだ答えは、替えた先で同じパスのファイルを開いていても使わない: %s", async (_, ask, answer) => {
  expect(await answerAfterMove(ask, answer)).toEqual(KEPT);
});

test("ファイルを開いたときに読み始めた履歴も、作業場所を替えたら使わない", async () => {
  const t = await open();
  await run(() => void t.at.pane.openPath("a.md"));
  const real = globalThis.fetch;
  let reply!: (r: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((r) => (reply = r)));
  await t.files[0].answer("本体の中身");
  vi.stubGlobal("fetch", real);
  await t.move("/w/b");
  await run(() => reply(Response.json({ snapshots: [SNAPSHOT.meta] })));
  expect(t.at.pane.snapshots).toEqual([]);
});

test.each<[string, (p: Pane) => Promise<unknown>, () => Response]>([
  ["前の中身", (p) => p.viewSnapshot("a.md", "1"), () => Response.json(SNAPSHOT)],
  ["前の中身の失敗", (p) => p.viewSnapshot("a.md", "1"), failed],
  ["作成", (p) => p.createEntry(ENTRY), () => Response.json({ path: "new.md" }, { status: 201 })],
  ["削除", (p) => p.deleteCurrent(), () => Response.json({ kind: "file" })],
  ["復元", (p) => p.restoreActiveSnapshot(), () => Response.json({ path: "a.md" })],
])("答えを待つ間にほかのファイルを開いて書いたら、書きかけを消さず、前のファイルの中身も見せない: %s", async (_, ask, answer) => {
  const t = await openThenAsk(ask);
  await run(() => void t.at.pane.openPath("b.md"));
  await t.files[1].answer("b の中身");
  await run(() => t.at.pane.setDraft("b の書きかけ"));
  await t.answer(answer());
  expect({ ...t.shown(), activeSnapshot: t.at.pane.activeSnapshot, error: t.at.pane.error, opened: t.files.length }).toEqual({ path: "b.md", content: "b の中身", draft: "b の書きかけ", loading: false, activeSnapshot: null, error: null, opened: 2 });
});

test("復元を待つ間に開いたファイルの、見ている前の中身は閉じない", async () => {
  const t = await openThenAsk((p) => p.restoreActiveSnapshot());
  await run(() => void t.at.pane.openPath("b.md"));
  await t.files[1].answer("b の中身");
  await run(() => t.at.pane.setActiveSnapshot({ ...SNAPSHOT, content: "b の前の中身" }));
  await t.answer(Response.json({ path: "a.md" }));
  expect(t.at.pane.activeSnapshot?.content).toBe("b の前の中身");
});

test("削除を待つ間にほかを開いて同じファイルに戻っていたら、消えたファイルなので空にする", async () => {
  const t = await openThenAsk((p) => p.deleteCurrent());
  await run(() => void t.at.pane.openPath("b.md"));
  await t.files[1].answer("b の中身");
  await run(() => void t.at.pane.openPath("a.md"));
  await t.files[2].answer("本体の中身");
  await t.answer(Response.json({ kind: "file" }));
  expect(t.at.pane.file).toBeNull();
});

test.each<[string, (p: Pane) => Promise<unknown>, () => Response]>([
  ["作成", (p) => p.createEntry({ ...ENTRY, create_warnings: ["注意"] }), () => Response.json({ path: "new.md" }, { status: 201 })],
  ["削除", (p) => p.deleteCurrent(), () => Response.json({ kind: "file" })],
])("確かめのダイアログの間に作業場所が替わっても、替えた先の画面は変えない: %s", async (_, ask, answer) => {
  const t = await openThenAsk(ask, async (s) => {
    await s.move("/w/b");
    await run(() => void s.at.pane.openPath("a.md"));
    await s.files[1].answer("b の中身");
  });
  await t.answer(answer());
  expect({ ...t.shown(), opened: t.files.length }).toEqual({ path: "a.md", content: "b の中身", draft: "b の中身", loading: false, opened: 2 });
});

/** その道への頼みを待たせ、頼んだ順の答え方を返す（ほかの頼みは前のまま） */
function holdRequests(path: string) {
  const real = globalThis.fetch;
  const held: ((r: Response) => Promise<void>)[] = [];
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => (new URL(input, "http://localhost").pathname.endsWith(path) ? new Promise<Response>((resolve) => held.push((r) => run(() => resolve(r)))) : real(input, init)));
  return held;
}
const metaOf = (id: string) => ({ ...SNAPSHOT.meta, id });

test("前の中身を続けて選んだら、答えの届く順が入れ替わっても、最後に選んだものを見せる", async () => {
  const { at, files } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("中身");
  const held = holdRequests("/snapshot");
  await run(() => void at.pane.viewSnapshot("a.md", "1"));
  await run(() => void at.pane.viewSnapshot("a.md", "2"));
  await held[1](Response.json({ ...SNAPSHOT, meta: metaOf("2") }));
  await held[0](Response.json(SNAPSHOT));
  expect(at.pane.activeSnapshot?.meta.id).toBe("2");
});

test("履歴の一覧: ほかのファイルを開いたら前のファイルの分をすぐ消し、遅れて届いた分・失敗でも替えない", async () => {
  const { at, files } = await open();
  const held = holdRequests("/snapshots");
  const ids = () => at.pane.snapshots.map((s) => s.id);
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("a");
  await held[0](Response.json({ snapshots: [metaOf("a")] }));
  expect(ids()).toEqual(["a"]);
  // a.md の履歴を読み直している間に b.md を開く（成功と失敗の 2 通り）
  await run(() => void at.pane.openPath("a.md"));
  expect(ids()).toEqual([]);
  await files[1].answer("a");
  await run(() => void at.pane.openPath("a.md"));
  await files[2].answer("a");
  await run(() => void at.pane.openPath("b.md"));
  await files[3].answer("b");
  await held[3](Response.json({ snapshots: [metaOf("b")] }));
  await held[1](Response.json({ snapshots: [metaOf("a")] }));
  await held[2](failed());
  expect(ids()).toEqual(["b"]);
});

/** 書きかけを離れてよいかの確かめに、順に答える（null = キャンセル）。返す関数は、聞かれた数 */
function answerLeave(answers: (string | null)[]) {
  let asked = 0;
  setAskHost((req) => {
    if (req.kind === "choice") req.resolve(answers[asked++] ?? null, false, []);
  });
  onTestFinished(() => setAskHost(undefined));
  return () => asked;
}

test("消したファイルの履歴: 書きかけがあれば離れる前に確かめ、開いたら、読んでいる途中のファイルの答えは使わない", async () => {
  const { at, files, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("a");
  await run(() => at.pane.setDraft("書きかけ"));
  const asked = answerLeave([null, null, "discard"]);
  // 書いているファイルが外で消えたときも、同じパスでも聞く
  await run(() => at.pane.openDeletedHistory({ ...ENTRY, path: "a.md" }));
  expect(shown()).toMatchObject({ path: "a.md", draft: "書きかけ" });
  await run(() => at.pane.openDeletedHistory({ ...ENTRY, path: "gone.md" }));
  expect(shown()).toMatchObject({ path: "a.md", draft: "書きかけ" });
  await run(() => at.pane.openDeletedHistory({ ...ENTRY, path: "gone.md" }));
  expect(shown()).toEqual({ path: "gone.md", content: null, draft: "", loading: false });
  expect(asked()).toBe(3);
  await run(() => void at.pane.openPath("b.md"));
  await run(() => at.pane.openDeletedHistory({ ...ENTRY, path: "gone.md" }));
  await files[1].answer("b");
  expect(shown()).toEqual({ path: "gone.md", content: null, draft: "", loading: false });
});

test("消したファイルの履歴を待つ間にほかを開いたら、その履歴を見せない", async () => {
  const { at, files } = await open();
  const held = holdRequests("/snapshots");
  await run(() => at.pane.setActiveSnapshot(SNAPSHOT));
  await run(() => void at.pane.openDeletedHistory({ ...ENTRY, path: "gone.md" }));
  // 前に見ていた中身も、すぐ閉じる
  expect(at.pane.activeSnapshot).toBeNull();
  await run(() => void at.pane.openPath("b.md"));
  await held[0](Response.json({ snapshots: [metaOf("gone")] }));
  await files[0].answer("b");
  expect([at.pane.snapshots, at.pane.activeSnapshot, files.length]).toEqual([[], null, 1]);
});

test("作ったとき: いまのファイルに書きかけがあれば、離れる前に確かめてから開く", async () => {
  const t = await openThenAsk((p) => p.createEntry(ENTRY));
  await run(() => t.at.pane.setDraft("a の書きかけ"));
  const asked = answerLeave([null]);
  await t.answer(Response.json({ path: "new.md" }, { status: 201 }));
  expect({ ...t.shown(), asked: asked() }).toEqual({ path: "a.md", content: "本体の中身", draft: "a の書きかけ", loading: false, asked: 1 });
});

test("ほかのファイルへ移る確かめの間に、作った答えが届いても、確かめを重ねず、選んだほうを開く", async () => {
  const t = await openThenAsk((p) => p.createEntry(ENTRY));
  await run(() => t.at.pane.setDraft("a の書きかけ"));
  const waiting: (() => void)[] = [];
  setAskHost((req) => void (req.kind === "choice" && waiting.push(() => req.resolve("discard", false, []))));
  await run(() => void t.at.pane.openPath("b.md"));
  await t.answer(Response.json({ path: "new.md" }, { status: 201 }));
  expect(waiting).toHaveLength(1);
  await run(() => waiting[0]());
  await t.files[1].answer("b の中身");
  expect([t.shown().path, t.files.length]).toEqual(["b.md", 2]);
});

test("離れる前の確かめの間に作業場所が替わったら、替えた先で開かない", async () => {
  const { at, files, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("a");
  await run(() => at.pane.setDraft("書きかけ"));
  let answer = () => {};
  setAskHost((req) => void (req.kind === "choice" && (answer = () => req.resolve("discard", false, []))));
  onTestFinished(() => setAskHost(undefined));
  await run(() => void at.pane.openPath("b.md"));
  await move("/w/b");
  await run(() => answer());
  expect([shown(), files.length]).toEqual([EMPTY, 1]);
});

const saved = () => Response.json({ hash: "新", content: "a を保存", effect: "next_chat", busy_chats: 0 });

test("保存の答えが、次のファイルを読んでいる間に届いても、前のファイルの知らせと履歴を出さない", async () => {
  const t = await openThenAsk((p) => p.saveContent("a を保存"));
  await run(() => void t.at.pane.openPath("b.md"));
  const held = holdRequests("/snapshots");
  await t.answer(saved());
  await t.files[1].answer("b の中身");
  expect([t.at.pane.saveNotice, t.at.pane.draft, held.length]).toEqual([null, "b の中身", 1]);
});

test("保存の答えを待つ間にほかを開いて戻ったら、読み直して、触っていないのに書きかけにならない", async () => {
  const t = await openThenAsk((p) => p.saveContent("a を保存"));
  await run(() => void t.at.pane.openPath("b.md"));
  await t.files[1].answer("b の中身");
  await run(() => void t.at.pane.openPath("a.md"));
  await t.files[2].answer("本体の中身");
  await t.answer(saved());
  await t.files[3].answer("a を保存");
  expect({ ...t.shown(), dirty: t.at.pane.dirty }).toEqual({ path: "a.md", content: "a を保存", draft: "a を保存", loading: false, dirty: false });
});
