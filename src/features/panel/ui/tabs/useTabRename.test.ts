import assert from "node:assert/strict";
import { Square } from "lucide-react";
import type { ComponentProps, MouseEvent } from "react";
import { test } from "vitest";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { commitName } from "@/foundation/ui/testing/commitName";
import { renderSteps } from "@/foundation/ui/testing/renderSteps";
import { newChatTab } from "@/features/panel/ui/tabData";
import { testTabKind, useTestPanelStore } from "@/features/panel/ui/testing";
import { PanelTab } from "./PanelTab";
import { useTabRename } from "./useTabRename";

/** 名前を「前の名前」にしてあるタブの名前をダブルクリックし、出てきた欄に typed を書いて決めたときに、タブの種類の submit に渡ったもの */
function submitted(typed: string, rule: { allowEmpty?: boolean } = {}) {
  const names: string[] = [];
  useTestPanelStore({ kinds: [testTabKind("new", { rename: { initial: () => "前の名前", max: 10, submit: (_, name) => void names.push(name), ...rule } })] });
  const tab = newChatTab("new-1");
  const Tab = () => {
    const rename = useTabRename();
    const none = () => {};
    return PanelTab({ active: true, icon: Square, label: "前の名前", onSelect: none, onClose: none, onRename: () => rename.start(tab.key), editor: rename.editorFor("kanban:1", tab) });
  };
  let field: ComponentProps<typeof InlineName> | undefined;
  renderSteps(Tab, [(find) => find("button").onDoubleClick?.({} as MouseEvent<HTMLButtonElement>), (find) => void (field = find(InlineName))]);
  assert.ok(field);
  commitName(field, typed);
  return names;
}

test("タブの名前: 名前のダブルクリックで欄にし、書いた名前を種類に渡す。空は、種類が空でも決められるとき（allowEmpty）だけ渡す", () => {
  assert.deepEqual(submitted("新しい名前"), ["新しい名前"]);
  assert.deepEqual(submitted(""), []);
  assert.deepEqual(submitted("", { allowEmpty: true }), [""]);
});
