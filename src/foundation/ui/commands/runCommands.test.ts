import assert from "node:assert/strict";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { commands, paletteCommands, type Command, type CommandContext } from "./index";

installMemoryStorage();

const main: CommandContext = { window: "main", route: null, projectId: null };

test("paletteCommands: paletteTargets は相手ごとに 1 行ずつ出し、相手が空なら出さない", () => {
  const ran: string[] = [];
  const op = (id: string, extra: Partial<Command> = {}): Command => ({ id, title: id, group: "操作", run: () => {}, ...extra });
  const target = (key: string) => ({ key, name: key, detail: `${key} のノート`, run: () => void ran.push(key) });
  useTestContributions([op("t.many", { paletteTargets: () => [target("a"), target("b")] }), op("t.none", { paletteTargets: () => [] })].map((c) => commands.item(c)));
  const listed = paletteCommands(main);
  assert.deepEqual(
    listed.map((p) => [p.command.id, p.target?.key]),
    [
      ["t.many", "a"],
      ["t.many", "b"],
    ],
  );
  listed[1].target?.run();
  assert.deepEqual(ran, ["b"]);
});
