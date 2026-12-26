import { expect, onTestFinished, test, vi } from "vitest";
import type { Project } from "@shared/projects/types";
import { mount } from "@/foundation/ui/testing/render";
import { useProjectMoves } from "./useProjectMoves";

test("縦並びで、選んだプロジェクトが替わったときだけスクロールする（名前などが変わっただけでは動かさない）", async () => {
  const scroll = vi.fn();
  // jsdom にはスクロールがない
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scroll });
  onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"));
  function Part({ current }: { current: Project }) {
    useProjectMoves({ layout: "stack", ordered: [], index: 0, current, go: () => {} });
    return (
      <div className="workspace-stack">
        <div data-project-id="1" />
        <div data-project-id="2" />
      </div>
    );
  }
  let current = { id: 1, name: "前の名前" } as Project;
  const m = await mount(() => <Part current={current} />);
  expect(scroll).toHaveBeenCalledTimes(1);
  current = { id: 1, name: "新しい名前" } as Project;
  await m.draw();
  expect(scroll).toHaveBeenCalledTimes(1);
  current = { id: 2, name: "ほか" } as Project;
  await m.draw();
  expect(scroll).toHaveBeenCalledTimes(2);
});
