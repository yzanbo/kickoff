import { expect, test } from "vitest";
import { makeCandidateItem } from "@shared/tasks/testing";
import { mount, run } from "@/foundation/ui/testing/render";
import type { BoardView } from "./boardModel";
import type { TaskScreen } from "./taskScreenModel";
import { useCandidateEdit } from "./useCandidateEdit";

type Input = Parameters<typeof useCandidateEdit>[0];
const viewOf = (...paths: string[]) => ({ pending: [], phases: [], candidates: { items: paths.map((p) => makeCandidateItem(p)), folders: [], closed: [] } }) as unknown as BoardView;

async function setup() {
  let edit!: ReturnType<typeof useCandidateEdit>;
  let props: { projectId: number; screen: TaskScreen; view: BoardView | null } = { projectId: 9301, screen: "candidates", view: null };
  const rest = { visible: true, menu: { menu: null } as unknown as Input["menu"], showCandidates: () => {}, followFound: () => {} };
  function Part({ input, tell }: { input: Input; tell: (e: ReturnType<typeof useCandidateEdit>) => void }) {
    tell(useCandidateEdit(input));
    return null;
  }
  const m = await mount(() => <Part input={{ ...rest, ...props }} tell={(e) => (edit = e)} />, { strict: true });
  await run(() => edit.startRename("candidate", "案.md"));
  return { edit: () => edit, editing: () => edit.editing?.path ?? null, set: (next: Partial<typeof props>) => ((props = { ...props, ...next }), m.draw()) };
}

test("候補の名前の欄: 行が出る前は残し、一度出たあとで行がなくなったら閉じて、行が戻っても開き直さない", async () => {
  const t = await setup();
  await t.set({ view: viewOf("ほか.md") });
  expect(t.editing()).toBe("案.md");
  await t.set({ view: viewOf("ほか.md", "案.md") });
  expect(t.editing()).toBe("案.md");
  await t.set({ view: viewOf("ほか.md") });
  expect(t.editing()).toBeNull();
  await t.set({ view: viewOf("案.md") });
  expect(t.editing()).toBeNull();
});

test("候補の名前の欄: ほかの画面・ほかのプロジェクトへ移ったら閉じ、戻っても開いたままにしない", async () => {
  for (const [away, back] of [[{ screen: "detail" }, { screen: "candidates" }], [{ projectId: 9302 }, { projectId: 9301 }]] as const) {
    const t = await setup();
    await t.set({ view: viewOf("案.md") });
    await t.set(away);
    await t.set(back);
    expect(t.editing()).toBeNull();
  }
});

test("書き終えた行へ動かすのを待つ間に一覧から離れたら、戻っても動かさない（一覧の中でタブを替えただけなら待つ）", async () => {
  const t = await setup();
  await t.set({ view: viewOf("案.md") });
  await run(() => t.edit().cancel(t.edit().editing!, "cancel", "案"));
  expect(t.edit().reveal).toEqual({ path: "案.md", focus: true });
  await t.set({ view: viewOf("案.md", "ほか.md") });
  expect(t.edit().reveal).not.toBeNull();
  await t.set({ screen: "detail" });
  await t.set({ screen: "candidates" });
  expect(t.edit().reveal).toBeNull();
});
