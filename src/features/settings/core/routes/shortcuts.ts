// いまのショートカットの一覧の知らせ（取り決め @shared/settings/contract.ts。AI の list_shortcuts が読む）
import { z } from "zod";
import { shortcutsContract } from "@shared/settings/contract";
import { SHORTCUT_REPORT_MAX_ROWS } from "@shared/settings/shortcuts";
import { implement } from "@/foundation/core/http/implement";
import type { ShortcutsRegistry } from "@/features/settings/core/shortcuts";

/** 画面の文字（名前・キーの表示。長すぎるものは断る） */
const text = z.string().max(200);
const keys = z.array(text).max(100);
const rowSchema = z.object({
  group: text,
  title: text,
  where: text,
  keys,
  each_keys: keys,
  default_keys: keys,
  changed: z.boolean(),
  changeable: z.boolean(),
});

/**
 * 画面のメインのウィンドウが、開いたとき・キーを変えたとき・コアにつなぎ直したときに、いまの一覧を全部知らせる。
 * コアは覚えておくだけ（保存しない）。端末には開かない（スマホの一覧は入れない）
 */
export function shortcutsRoutes({ shortcuts }: { shortcuts: ShortcutsRegistry }) {
  return implement(shortcutsContract, {
    context: {},
    "PUT /api/shortcuts": {
      body: z.object({ rows: z.array(rowSchema).max(SHORTCUT_REPORT_MAX_ROWS) }),
      run: ({ body }) => shortcuts.report(body.rows),
    },
  });
}
