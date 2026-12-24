import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { whenDragEnds } from "./dragGhost";

/** つかんだ物の代わり（isConnected が false なら、ドラッグの間に作り直されて画面から外れている） */
class GrabbedNode extends EventTarget {
  isConnected = true;
}

test("つかんだ物が画面から外れていても、終わりを 1 回だけ受け、そのときだけ document へも知らせ直す", () => {
  const page = new EventTarget();
  vi.stubGlobal("Node", GrabbedNode);
  vi.stubGlobal("DragEvent", Event);
  vi.stubGlobal("document", page);
  const heard: string[] = [];
  page.addEventListener("dragend", () => heard.push("document"));
  for (const [name, isConnected] of [["そのままの物", true], ["外れた物", false]] as const) {
    const grabbed = Object.assign(new GrabbedNode(), { isConnected });
    whenDragEnds({ target: grabbed }, () => heard.push(name));
    grabbed.dispatchEvent(new Event("dragend"));
    grabbed.dispatchEvent(new Event("dragend"));
  }
  // そのままの物の知らせは、画面の親をたどって document に届く（ここで知らせ直すと 2 回になる）
  assert.deepEqual(heard, ["そのままの物", "document", "外れた物"]);
});
