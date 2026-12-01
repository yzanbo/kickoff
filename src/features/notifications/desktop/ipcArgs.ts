// 画面から届くメニューバーの IPC の引数の形（zod）。取り決め（@shared/notifications/ipc の MENUBAR_IPC）の引数と同じ形にし、違えば typecheck で分かる
import { MENUBAR_IPC } from "@shared/notifications/ipc";
import type { Same } from "@shared/foundation/contract";
import { none } from "@/foundation/desktop/ipc/args";
import type { ArgSchemasFor, ArgsOfTable, ZodArgsOf } from "@/foundation/desktop/ipc/register";

export const menubarArgs = {
  menubar: {
    takeOpenRequest: none,
  },
} satisfies ArgSchemasFor<typeof MENUBAR_IPC>;
true satisfies Same<ArgsOfTable<typeof MENUBAR_IPC>, ZodArgsOf<typeof menubarArgs>>;
