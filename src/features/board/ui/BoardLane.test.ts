import assert from "node:assert/strict";
import { test } from "vitest";
import { FoldHead } from "@/foundation/ui/kit/FoldHead";
import { elementsOf } from "@/foundation/ui/testing/elements";
import { BoardLane } from "./BoardLane";
import { boardModelOf } from "./testing";

test("レーンの見出しの数: アーカイブ済みを出していても数えず、下書きは数える", () => {
  const model = boardModelOf("project", { view: "board", lanes: "group", columns: "state" });
  assert.ok(model.kind === "kanban" && model.sections);
  const counts = model.sections[0].lanes.map((lane) => {
    const drawn = BoardLane({ model: lane, open: true, onToggle: () => {}, tint: { className: "" }, budget: 0, onMenu: () => {}, list: false, showProject: false, drag: null, children: () => null });
    return [lane.bucket.label, elementsOf(drawn, FoldHead).map((head) => head.props.count)];
  });
  assert.deepEqual(counts, [["G4", [3]], ["G5", [1]], ["No Chat Group", [4]]]);
});
