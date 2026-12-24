// 名前をその場で変える欄（InlineName）に書いて、Enter で決める（DOM のない所で。欄に渡す props は、欄を使う部品を呼んで取り出す）
import type { ComponentProps, KeyboardEvent } from "react";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { keyPress, renderSteps } from "./renderSteps";

/** 欄 field に typed を書いて Enter で決める（field の onSubmit か onCancel が呼ばれる）。typed は初めの値と違う文字にする。使った Enter を返す */
export function commitName(field: ComponentProps<typeof InlineName>, typed: string): KeyboardEvent<HTMLInputElement> {
  const enter = keyPress<HTMLInputElement>("Enter");
  renderSteps(
    () => InlineName(field),
    [
      (find) => find("input").onChange?.({ target: { value: typed } } as Parameters<NonNullable<ComponentProps<"input">["onChange"]>>[0]),
      (find) => find("input").onKeyDown?.(enter),
    ],
  );
  return enter;
}
