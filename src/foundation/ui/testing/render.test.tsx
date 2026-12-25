import { expect, test } from "vitest";
import { mount } from "./render";

test("画面のテストも、アプリと同じく React Compiler を通す", async () => {
  function Part({ text }: { text: string }) {
    return <i>{[text, text].join("・")}</i>;
  }
  expect(Part.toString()).toMatch(/_c\(|\$\[/);
  const m = await mount(() => <Part text="あ" />, { strict: true });
  expect(m.host.textContent).toBe("あ・あ");
});
