import { beforeEach, expect, test } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { typeInto } from "@/foundation/ui/testing/typeInto";
import { NoteFolderField } from "./NoteFolderField";

// 店の値を外から決められる欄（onSave の中で、店に入れる・戻す・断るの順を決める）
async function field(onSave: (next: string | null, put: (value: string | null) => Promise<void>) => Promise<void>) {
  let value: string | null = "/前";
  const m = await mount(() => <NoteFolderField label="場所" help="" value={value} fallback="/既定" onSave={(next) => onSave(next, put)} />);
  const put = async (next: string | null) => {
    value = next;
    await m.draw();
  };
  const input = m.host.querySelector("input")!;
  const press = (name: string) => run(() => [...m.host.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
  return { input, put, press, host: m.host };
}

let reject: (reason: Error) => void;
beforeEach(() => void (reject = () => {}));
const refused = () => new Promise<void>((_, no) => (reject = no));

test("ほかで変わったら、入力欄もそろえる", async () => {
  const f = await field(async () => {});
  await typeInto(f.input, "/書きかけ");
  await f.put("/外");
  expect(f.input.value).toBe("/外");
  await f.put(null);
  expect(f.input.value).toBe("");
});

test("保存を断られて前の値へ戻っても、打った値を残す（戻るのが先でも、断られるのが先でも）", async () => {
  const f = await field(async (next, put) => {
    await put(next);
    await refused();
  });
  await typeInto(f.input, "/だめ");
  await f.press("保存");
  await f.put("/前");
  expect(f.input.value).toBe("/前");
  await run(() => reject(new Error("使えません")));
  expect(f.input.value).toBe("/だめ");
  expect(f.host.textContent).toContain("使えません");

  await f.press("保存");
  await run(() => reject(new Error("使えません")));
  expect(f.input.value).toBe("/だめ");
  await f.put("/前");
  expect(f.input.value).toBe("/だめ");
});

test("断られたあとにほかで変わったら、打った値を残さずにそろえる（あとで前の値へ戻っても、打った値を出し直さない）", async () => {
  const f = await field(refused);
  await typeInto(f.input, "/だめ");
  await f.press("保存");
  await run(() => reject(new Error("使えません")));
  expect(f.input.value).toBe("/だめ");
  await f.put("/外");
  expect(f.input.value).toBe("/外");
  await f.put("/前");
  expect(f.input.value).toBe("/前");
});
