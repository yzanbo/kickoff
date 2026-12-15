// MCP 実機疎通プローブの起動スクリプト（scripts/probe-mcp.mjs）。実 CLI は砂場外（ターミナル等）から呼ぶ
import { spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tsx = path.join(root, "node_modules", ".bin", "tsx");
const cli = path.join(root, "src", "features", "ai", "core", "mcpProbe", "cli.ts");

const child = spawn(tsx, [cli, ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    if (child.exitCode === null) child.kill(sig);
  });
}

child.on("error", (err) => {
  console.error(`probe-mcp の起動に失敗しました: ${err.message}`);
  process.exit(2);
});

child.on("exit", (code, signal) => {
  if (signal) process.exit(2);
  process.exit(code ?? 2);
});
