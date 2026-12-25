// 名前をその場で変える欄（InlineName）に書いて終える（DOM のない所で。欄に渡す props は、欄を使う部品を呼んで取り出す）
import type { ComponentProps, FocusEvent, KeyboardEvent } from "react";
import { InlineName, type InlineNameEnd } from "@/foundation/ui/kit/InlineName";
import { keyPress, renderSteps } from "./renderSteps";

type Steps = Parameters<typeof renderSteps>[1];

/**
 * 欄 field に typed を書いて（null なら書かずに）end で終える（field の onSubmit か onCancel が呼ばれる）。typed は初めの値と違う文字にする。
 * 使ったキーを返す（blur では、どこにも渡していないキー）
 */
export function endName(field: ComponentProps<typeof InlineName>, typed: string | null, end: InlineNameEnd): KeyboardEvent<HTMLInputElement> {
  const key = keyPress<HTMLInputElement>(end === "cancel" ? "Escape" : "Enter");
  const write: Steps = typed === null ? [] : [(find) => find("input").onChange?.({ target: { value: typed } } as Parameters<NonNullable<ComponentProps<"input">["onChange"]>>[0])];
  const finish: Steps = [(find) => (end === "blur" ? find("input").onBlur?.({} as FocusEvent<HTMLInputElement>) : find("input").onKeyDown?.(key))];
  renderSteps(() => InlineName(field), [...write, ...finish]);
  return key;
}

/** 欄 field に typed を書いて Enter で決める（使った Enter を返す） */
export const commitName = (field: ComponentProps<typeof InlineName>, typed: string): KeyboardEvent<HTMLInputElement> => endName(field, typed, "commit");
