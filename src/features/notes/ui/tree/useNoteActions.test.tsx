import { expect, test, vi } from "vitest";
import type { NoteList } from "@shared/notes/types";
import { mount, run } from "@/foundation/ui/testing/render";
import { noteListStore } from "@/features/notes/ui/store";
import { datedNoteName } from "@shared/notes/names";
import { useNoteActions } from "./useNoteActions";

const PROJECT = 9001;

test("一覧をまだ読んでいない欄（閉じた欄）でも、空いている名前を選んで作る", async () => {
  const taken = `${datedNoteName("無題のノート", new Date())}.md`;
  const made: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url instanceof Request ? url.url : url);
    const method = init?.method ?? "GET";
    if (method === "POST") {
      made.push((JSON.parse(String(init?.body)) as { path: string }).path);
      return Response.json({}, { status: 201 });
    }
    expect(path).toContain("/notes");
    return Response.json({ dir: "/notes", entries: [{ path: taken, dir: false }] } as unknown as NoteList);
  });
  let actions!: ReturnType<typeof useNoteActions>;
  function Part({ tell }: { tell: (a: ReturnType<typeof useNoteActions>) => void }) {
    tell(useNoteActions(PROJECT, "notes", { onMoved: () => {} }));
    return null;
  }
  await mount(() => <Part tell={(a) => (actions = a)} />);
  expect(noteListStore("notes").get(PROJECT).data).toBeUndefined();
  await run(() => actions.createNote(""));
  expect(made).toHaveLength(1);
  expect(made[0]).not.toBe(taken);
});

test("同じ名前がもうあると断られたら、次の番号で作り直す。ほかの失敗は 1 回でやめる", async () => {
  const base = datedNoteName("無題のノート", new Date());
  const made: string[] = [];
  let status = 409;
  vi.stubGlobal("fetch", async (_url: string | URL | Request, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "POST") return Response.json({ dir: "/notes", entries: [] });
    made.push((JSON.parse(String(init?.body)) as { path: string }).path);
    return made.length < 3 ? Response.json({ error: "もうあります" }, { status }) : Response.json({}, { status: 201 });
  });
  let actions!: ReturnType<typeof useNoteActions>;
  function Part({ tell }: { tell: (a: ReturnType<typeof useNoteActions>) => void }) {
    tell(useNoteActions(PROJECT, "notes", { onMoved: () => {} }));
    return null;
  }
  await mount(() => <Part tell={(a) => (actions = a)} />);
  await run(() => actions.createNote(""));
  expect(made).toEqual([`${base}.md`, `${base}-2.md`, `${base}-3.md`]);
  made.length = 0;
  status = 400;
  await run(() => actions.createNote(""));
  expect(made).toEqual([`${base}.md`]);
});
