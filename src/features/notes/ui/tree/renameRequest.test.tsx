import { NotebookPen } from "lucide-react";
import { expect, onTestFinished, test, vi } from "vitest";
import { makeProject } from "@shared/projects/testing";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { readFold, setFold } from "@/foundation/ui/hooks/useFold";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { swapContributions } from "@/foundation/ui/points";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { createPanelStore, installPanelStore } from "@/features/panel/ui";
import { noteOwnerFold } from "./noteSectionFold";
import { useNoteSection } from "./useNoteSection";
import { useNoteTab } from "./useNoteTab";

const PROJECT = 9005;
type Tab = ReturnType<typeof useNoteTab>;
type Section = ReturnType<typeof useNoteSection>;

function SectionPart({ tab, tell }: { tab: Tab; tell: (s: Section) => void }) {
  const props = { projectId: PROJECT, area: "notes", title: "ノート", icon: NotebookPen, fold: noteOwnerFold(PROJECT, false), shownPath: "", onOpen: async () => {}, query: "", active: true, onActivate: () => {}, moveTargets: [], emptyHint: "" } as const;
  tell(useNoteSection({ ...props, renameRequest: tab.renameRequest, onRenameRequestTaken: () => tab.setRenameRequest(null) }));
  return null;
}

function Screen({ listed, tellTab, tellSection }: { listed: boolean; tellTab: (t: Tab) => void; tellSection: (s: Section) => void }) {
  const tab = useNoteTab({ projectId: PROJECT });
  tellTab(tab);
  return listed ? <SectionPart tab={tab} tell={tellSection} /> : null;
}

async function open({ listed = true, notes = [] as string[] } = {}) {
  installMemoryStorage();
  onTestFinished(swapContributions([]));
  const before = installPanelStore(createPanelStore({ kinds: [], surfaces: [] }));
  onTestFinished(() => void installPanelStore(before));
  // ノートの既定の場所の店はテストをまたいで残るので、前後で読み直させる
  const forget = () => publishServerEvent({ type: "project", project: makeProject(PROJECT) });
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "GET") return Response.json({}, { status: 201 });
    if (String(url).endsWith("/api/projects")) return Response.json([]);
    if (String(url).endsWith("/api/project-groups")) return Response.json({ groups: [], ungrouped_position: null });
    return Response.json(String(url).endsWith("/api/notes/defaults") ? {} : { dir: "/notes", entries: notes.map((path) => ({ path, dir: false })) });
  });
  forget();
  onTestFinished(forget);
  const fold = noteOwnerFold(PROJECT, false);
  setFold(fold.place, fold.key, false);
  const at = { tab: undefined as unknown as Tab, section: undefined as unknown as Section, listed };
  const m = await mount(() => <Screen listed={at.listed} tellTab={(t) => (at.tab = t)} tellSection={(s) => (at.section = s)} />, { strict: true });
  return { at, draw: m.draw, opened: () => readFold(fold.place, fold.key) };
}

test("空の画面の「新しいノート」: 閉じた欄を開き、作ったノートの名前を変え始める。欄が後から出ても受け取る", async () => {
  const { at, draw, opened } = await open({ listed: false });
  await run(() => at.tab.emptyActions.createNote(""));
  at.listed = true;
  await draw();
  expect(at.section.renaming?.path).toMatch(/\.md$/);
  expect(opened()).toBe(true);
});

test("名前の変更が終わったら頼みを片付け、欄を出し直しても、また変更の欄を開かない", async () => {
  const { at, draw } = await open();
  await run(() => at.tab.emptyActions.createNote(""));
  expect(at.section.renaming).not.toBeNull();
  await run(() => at.section.endRename());
  expect([at.section.renaming, at.tab.renameRequest]).toEqual([null, null]);
  at.listed = false;
  await draw();
  at.listed = true;
  await draw();
  expect(at.section.renaming).toBeNull();
});

test("書いた名前がもうあって書き直してもらう間は、頼みを片付けず、欄も開いたままにする", async () => {
  setAskHost((req) => req.kind === "confirm" && req.resolve(true, [], ""));
  onTestFinished(() => setAskHost(undefined));
  const { at } = await open({ notes: ["会議.md"] });
  await run(() => at.tab.emptyActions.createNote(""));
  const made = at.tab.renameRequest!;
  const node = { path: made, dir: false } as Parameters<Section["rename"]>[0];
  await vi.waitFor(() => expect(at.section.hasNotes).toBe(true));
  await run(() => at.section.rename(node, "会議"));
  expect([at.tab.renameRequest, at.section.renaming?.path]).toEqual([made, made]);
  // 仮の名前のままに決めた
  await run(() => at.section.rename(node, made.replace(/\.md$/, "")));
  expect([at.tab.renameRequest, at.section.renaming]).toEqual([null, null]);
});
