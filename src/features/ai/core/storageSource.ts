// AI のツールの使用容量（設定の「ストレージ」。見るだけ）。ターミナルで使った会話も入るフォルダを、そのまま数える
import os from "node:os";
import path from "node:path";
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { listMeasured, MEASURE_COST, measurePlaces, type StorageSource } from "@/features/storage/core/index";
import { CLAUDE_ENV } from "./providers/claude/internals";

/** 会話・設定を置くフォルダ（出さない AI は null） */
const DATA_DIRS: Record<ProviderId, ((home: string) => string) | null> = {
  claude: (home) => process.env[CLAUDE_ENV.configDir] || path.join(home, ".claude"),
  codex: (home) => process.env.CODEX_HOME || path.join(home, ".codex"),
  gemini: (home) => path.join(home, ".gemini"),
  copilot: null,
  cursor: null,
};

export const aiStorageSource = (home: string = os.homedir()): StorageSource => ({
  id: "ai.tools",
  kind: "aiTools",
  cost: MEASURE_COST.large,
  ...measurePlaces(() => Object.fromEntries(PROVIDER_IDS.map((id) => [id, DATA_DIRS[id] === null ? [] : [DATA_DIRS[id](home)]]))),
  ...listMeasured(PROVIDER_LABELS),
});
