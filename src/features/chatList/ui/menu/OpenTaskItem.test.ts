import assert from "node:assert/strict";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import type { OpenTarget } from "@/foundation/ui/navigation/open";
import { OpenScopeProvider } from "@/foundation/ui/navigation/openScope";
import { OpenTaskItem } from "./OpenTaskItem";

test("OpenTaskItem: 押すと、見出しのプロジェクトのそのタスクを開く", () => {
  const opened: OpenTarget[] = [];
  let item: ReactNode;
  // 部品を直に呼んで、項目の onSelect を読む（DOM がなくても押せる）
  function Probe() {
    item = OpenTaskItem({ projectId: 3, number: 126 });
    return null;
  }
  const scope = { label: "テスト", accepts: () => true, open: (target: OpenTarget) => void opened.push(target) };
  renderToString(createElement(OpenScopeProvider, { value: scope }, createElement(Probe)));
  assert.ok(isValidElement<{ onSelect: () => void }>(item));
  item.props.onSelect();
  assert.deepEqual(opened, [{ kind: "task", projectId: 3, number: 126 }]);
});
