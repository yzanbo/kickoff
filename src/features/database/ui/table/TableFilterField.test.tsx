import { expect, test } from "vitest";
import type { DbRowFilter } from "@shared/database/types";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { TableFilterField } from "./TableFilterField";

installMemoryStorage();

const typeIn = (el: HTMLInputElement, value: string) =>
  run(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

async function open(columns: string[], applied?: DbRowFilter) {
  const asked: (DbRowFilter | null)[] = [];
  const props = { columns, applied };
  const m = await mount(() => <TableFilterField {...props} onApply={(f) => asked.push(f)} />);
  return {
    asked,
    value: () => m.host.querySelector<HTMLInputElement>('input[aria-label="値"]'),
    column: () => m.host.querySelector<HTMLSelectElement>('select[aria-label="列"]')?.value,
    where: () => m.host.querySelector<HTMLInputElement>('input[aria-label="WHERE の式"]')?.value,
    apply: () => run(() => m.host.querySelector<HTMLButtonElement>(".btn-primary")!.click()),
    set: (next: Partial<typeof props>) => (Object.assign(props, next), m.draw()),
  };
}

test("列が届く前からある行には先頭の列を補い、「絞る」もその列で当てる", async () => {
  const t = await open([]);
  await typeIn(t.value()!, "5");
  await t.set({ columns: ["id", "title"] });
  expect({ column: t.column(), value: t.value()?.value }).toEqual({ column: "id", value: "5" });
  await t.apply();
  expect(t.asked).toEqual([{ filters: [{ column: "id", op: "eq", value: "5" }], where: null }]);
});

test("ほかから絞り込みが変わったら下書きをそろえ、変わっていなければ書きかけを残す", async () => {
  const t = await open(["id", "title"]);
  await typeIn(t.value()!, "書きかけ");
  await t.set({ columns: ["id", "title"] });
  expect(t.value()?.value).toBe("書きかけ");
  await t.set({ applied: { filters: [{ column: "title", op: "eq", value: "甲" }], where: null } });
  expect({ column: t.column(), value: t.value()?.value }).toEqual({ column: "title", value: "甲" });
  await t.set({ applied: { filters: [], where: "id > 3" } });
  expect(t.where()).toBe("id > 3");
  await t.set({ applied: undefined });
  expect({ column: t.column(), value: t.value()?.value }).toEqual({ column: "id", value: "" });
});
