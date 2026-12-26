import { NotebookPen } from "lucide-react";
import { useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import type { NoteDefaults } from "@shared/notes/types";
import { makeProject } from "@shared/projects/testing";
import { ALL_NOTES_FOLD_PLACE, allNotesFoldKey } from "@/features/notes/ui/allNotes/allNotesModel";
import { useAllNotesPage } from "@/features/notes/ui/allNotes/useAllNotesPage";
import { shownNoteViews } from "@/features/notes/ui/newNote";
import { setFold, useFold } from "@/foundation/ui/hooks/useFold";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { swapContributions } from "@/foundation/ui/points";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { createPanelStore, installPanelStore } from "@/features/panel/ui";
import { NoteSplit } from "./NoteSplit";
import { storage } from "@/features/notes/ui/storage";
import { noteOwnerFold } from "./noteSectionFold";
import { sectionKey } from "./noteMoveModel";
import { useNoteSection } from "./useNoteSection";
import { useNoteTab } from "./useNoteTab";

const PROJECT = 9002;
configureRouter({ projectViews: ["board"], defaultView: "board", allViews: ["projects"], defaultAllView: "projects" });

function stubNotes(defaults: Partial<NoteDefaults> = {}) {
  const made: string[] = [];
  // ノートの既定の場所の店はテストをまたいで残るので、前のテストの値を読み直させる（終わったら、次のテストにも読み直させる）
  const forget = () => publishServerEvent({ type: "project", project: makeProject(PROJECT) });
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "POST" && String(url).endsWith("/notes")) {
      made.push((JSON.parse(String(init?.body)) as { path: string }).path);
      return Response.json({}, { status: 201 });
    }
    if (String(url).endsWith("/api/notes/defaults")) return Response.json(defaults);
    if (String(url).endsWith("/api/projects")) return Response.json([]);
    if (String(url).endsWith("/api/project-groups")) return Response.json({ groups: [], ungrouped_position: null });
    return Response.json({ dir: "/notes", entries: [] });
  });
  forget();
  onTestFinished(forget);
  return made;
}

function Section({ requested, onTaken }: { requested: boolean; onTaken: () => void }) {
  useNoteSection({
    projectId: PROJECT, area: "notes", title: "ノート", icon: NotebookPen, fold: { place: "test", key: "p", defaultOpen: true }, shownPath: "", onOpen: async () => {}, query: "", active: true,
    onActivate: () => {}, moveTargets: [], emptyHint: "", newNoteRequest: requested, onNewNoteRequestTaken: onTaken,
  });
  return null;
}

test("一覧を隠していても、キーの「新しいノート」で一覧を出して 1 つだけ作る", async () => {
  installMemoryStorage();
  onTestFinished(swapContributions([]));
  const before = installPanelStore(createPanelStore({ kinds: [], surfaces: [] }));
  onTestFinished(() => void installPanelStore(before));
  const made = stubNotes();
  writeSetting(storage.settings.listHidden, true);
  function Tab() {
    const [asked, setAsked] = useState(true);
    const t = useNoteTab({ projectId: PROJECT, newNote: asked, takeRequest: () => setAsked(false) });
    return (
      <NoteSplit refreshing={false} onRefresh={() => {}} query="" onQuery={() => {}} main={null}>
        <Section requested={t.newNoteSection !== null} onTaken={() => t.setNewNoteRequest(false)} />
      </NoteSplit>
    );
  }
  await mount(() => <Tab />, { strict: true });
  await run(() => new Promise((r) => setTimeout(r)));
  expect({ hidden: readSetting(storage.settings.listHidden), made: made.length }).toEqual({ hidden: false, made: 1 });
});

// 閉じた持ち主の見出しの中の「AI に見せないノート」の行を選んでいるときの頼み（閉じている間は、その行を描かない）
function preparePanels() {
  installMemoryStorage();
  onTestFinished(swapContributions([]));
  const before = installPanelStore(createPanelStore({ kinds: [], surfaces: [] }));
  onTestFinished(() => void installPanelStore(before));
}

test("ツールパネルのノート: 閉じた見出しの中の行に作るなら、見出しも開く", async () => {
  preparePanels();
  stubNotes({ common_project_id: null, ai_hidden_unavailable: null });
  const owner = noteOwnerFold(PROJECT, false);
  setFold(owner.place, owner.key, false);
  let tab!: ReturnType<typeof useNoteTab>;
  let open = true;
  function Tab({ asked, tell }: { asked: boolean; tell: (t: ReturnType<typeof useNoteTab>, open: boolean) => void }) {
    tell(useNoteTab({ projectId: PROJECT, newNote: asked }), useFold(owner.place, owner.key).open);
    return null;
  }
  let asked = false;
  const m = await mount(() => <Tab asked={asked} tell={(t, o) => ((tab = t), (open = o))} />);
  await run(() => tab.setActiveSection(sectionKey(PROJECT, "ai_hidden")));
  expect(open).toBe(false);
  asked = true;
  await m.draw();
  expect({ open, section: tab.newNoteSection }).toEqual({ open: true, section: sectionKey(PROJECT, "ai_hidden") });
});

test("ツールパネルのノート: 共通のノートの「AI に見せないノート」を選んでいたら、AI に見えるプロジェクトの欄でなくそこに作り、共通の見出しも開く", async () => {
  preparePanels();
  const COMMON = 9003;
  stubNotes({ common_project_id: COMMON, ai_hidden_unavailable: null });
  const owner = noteOwnerFold(COMMON, true);
  setFold(owner.place, owner.key, false);
  let tab!: ReturnType<typeof useNoteTab>;
  let open = true;
  function Tab({ asked, tell }: { asked: boolean; tell: (t: ReturnType<typeof useNoteTab>, open: boolean) => void }) {
    tell(useNoteTab({ projectId: PROJECT, newNote: asked }), useFold(owner.place, owner.key).open);
    return null;
  }
  let asked = false;
  const m = await mount(() => <Tab asked={asked} tell={(t, o) => ((tab = t), (open = o))} />);
  await run(() => tab.setActiveSection(sectionKey(COMMON, "ai_hidden")));
  asked = true;
  await m.draw();
  expect({ open, section: tab.newNoteSection }).toEqual({ open: true, section: sectionKey(COMMON, "ai_hidden") });
});

test("全ノートの画面: 隠した一覧を出し、閉じた見出しの中の行に作るなら、見出しも開く", async () => {
  preparePanels();
  stubNotes({ common_project_id: PROJECT, ai_hidden_unavailable: null });
  writeSetting(storage.settings.listHidden, true);
  const key = allNotesFoldKey(PROJECT, true, "notes");
  setFold(ALL_NOTES_FOLD_PLACE, key, false);
  let page!: ReturnType<typeof useAllNotesPage>;
  let open = true;
  function Page({ tell }: { tell: (p: ReturnType<typeof useAllNotesPage>, open: boolean) => void }) {
    tell(useAllNotesPage(), useFold(ALL_NOTES_FOLD_PLACE, key).open);
    return null;
  }
  await mount(() => <Page tell={(p, o) => ((page = p), (open = o))} />);
  await run(() => page.setActiveSection(sectionKey(PROJECT, "ai_hidden")));
  await run(() => void shownNoteViews.run());
  expect({ open, hidden: readSetting(storage.settings.listHidden), section: page.newNoteSection }).toEqual({ open: true, hidden: false, section: sectionKey(PROJECT, "ai_hidden") });
});
