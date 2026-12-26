import { Square } from "lucide-react";
import { expect, onTestFinished, test } from "vitest";
import { registerUnsaved } from "@/foundation/ui/document/unsaved";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { swapContributions } from "@/foundation/ui/points";
import { projectViews } from "@/features/projects/ui/projectViews";
import { createPanelStore, installPanelStore } from "@/features/panel/ui";
import { projectViewSurface } from "@/features/projects/ui/viewLeave";
import { storage } from "@/features/projects/ui/storage";
import { ToolPanelBody } from "./ToolPanel";
import { openToolView, takeToolViewOpenRequest, useToolViewOpenRequest } from "./toolViewOpenRequests";
import type { ToolViewOpenRequest } from "./toolViewRequest";

const PROJECT = 9003;
configureRouter({ projectViews: ["board"], defaultView: "board", allViews: ["projects"], defaultAllView: "projects" });

test("書きかけの確かめで画面の切り替えをやめたら、その画面への頼みも捨てる（あとで開いたときに勝手に開かない）", async () => {
  installMemoryStorage();
  const before = installPanelStore(createPanelStore({ kinds: [], surfaces: [] }));
  onTestFinished(() => void installPanelStore(before));
  onTestFinished(swapContributions(["db", "files"].map((id) => projectViews.item({ id, label: id, icon: Square, places: ["toolPanel"], Page: () => null } as never))));
  history.replaceState(null, "", `/#/projects/${PROJECT}`);
  const asked: AskRequest[] = [];
  setAskHost((r) => void asked.push(r));
  onTestFinished(() => setAskHost(undefined));
  onTestFinished(() => takeToolViewOpenRequest(PROJECT, "files"));
  writeSetting(storage.settings.sideView(PROJECT), "db");
  onTestFinished(registerUnsaved({ key: "db:test", surface: projectViewSurface({ place: "toolPanel", projectId: PROJECT, view: "db" }), title: "表", dirty: () => true, kept: () => false, stamp: () => "", save: async () => ({ ok: true }), discard: () => {} } as never));
  let pending: ToolViewOpenRequest | undefined;
  function Peek({ tell }: { tell: (r: ToolViewOpenRequest | undefined) => void }) {
    tell(useToolViewOpenRequest(PROJECT, "files"));
    return null;
  }
  await mount(() => (
    <>
      <ToolPanelBody projectId={PROJECT} />
      <Peek tell={(r) => (pending = r)} />
    </>
  ));
  await run(() => void openToolView(PROJECT, "files", { kind: "file", path: "a.ts" } as never));
  expect({ asked: asked.length, pending: pending !== undefined }).toEqual({ asked: 1, pending: true });
  await run(() => (asked[0].resolve as (value: null, rest: boolean, checked: boolean[]) => void)(null, false, []));
  expect({ view: readSetting(storage.settings.sideView(PROJECT)), pending }).toEqual({ view: "db", pending: undefined });
});
