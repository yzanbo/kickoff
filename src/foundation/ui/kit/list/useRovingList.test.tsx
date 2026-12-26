import { expect, test } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { useRovingList, type ActiveDescendantList } from "./useRovingList";

test("入力欄の候補: 条件の鍵が変わったときだけ、位置を頼んだ端へ戻す", async () => {
  let nav!: ActiveDescendantList;
  const props = { keys: ["a", "b", "c"], resetKey: "1", resetTo: undefined as "last" | undefined };
  function Part({ keys, resetKey, resetTo, tell }: typeof props & { tell: (n: ActiveDescendantList) => void }) {
    tell(useRovingList({ mode: "activeDescendant", keys, onPick: () => {}, resetKey, resetTo }));
    return null;
  }
  const m = await mount(() => <Part {...props} tell={(n) => (nav = n)} />);
  await run(() => nav.setIndex(2));
  props.keys = [...props.keys];
  await m.draw();
  expect(nav.index).toBe(2);
  props.resetKey = "2";
  await m.draw();
  expect(nav.index).toBe(0);
  Object.assign(props, { keys: ["a", "b"], resetKey: "3", resetTo: "last" });
  await m.draw();
  expect(nav.index).toBe(1);
  Object.assign(props, { keys: [], resetKey: "4" });
  await m.draw();
  expect(nav.index).toBe(-1);
});
