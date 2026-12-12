// Claude Code のコマンド・理由・失敗の文言（provider.ts から分けた定数だけのモジュール）

/** ターミナルの画面でしか意味のないコマンド（Kickoff の画面には同じ働きのものがあるか、使えない）。チャット欄の / には出さない */
export const TERMINAL_ONLY_COMMANDS = new Set([
  "exit",
  "quit",
  "vim",
  "theme",
  "terminal-setup",
  "statusline",
  "ide",
  "login",
  "logout",
  "upgrade",
  "doctor",
  "resume",
  "config",
  "help",
  "bug",
  "feedback",
  "model",
  "permissions",
  "hooks",
  "agents",
  "mcp",
  "memory",
  "status",
  "privacy-settings",
  "release-notes",
  "keybindings",
  "rewind",
  "export",
  // 見た目・調査用（ターミナルだけ）
  "color",
  "heapdump",
  // Kickoff の画面に同じものがある（推論の深さ・ファストモード・名前の変更）
  "effort",
  "fast",
  "rename",
]);

/** ファストモードが使われなかった理由（SDK の fast_mode_disabled_reason）の文 */
export const FAST_MODE_REASONS: Record<string, string> = {
  extra_usage_disabled: "追加の使用枠（extra usage）が無効です",
  model_not_allowed: "このモデルはファストモードに対応していません",
  free: "現在のプランでは使えません",
  preference: "設定で無効になっています",
  not_first_party: "このプロバイダーでは使えません",
  disabled_by_env: "環境変数で無効になっています",
  network_error: "状態を確認できませんでした",
};

/**
 * Claude Code が安全確認なしでツールの呼び出しを断ったときの文（SDK の permission_denials の auto_mode_unchecked）。
 * Auto mode の確認が動かなかったとき（no_check_in_session・no_verdict）と、Auto mode の外で人の承認が要ったのに聞ける相手がいなかったとき（nobody_to_ask。
 * Kickoff はいつも canUseTool で聞くので、ふだんは来ない）がある。断ったのは危ないと判断したからではないので、何をすれば進むかを書く
 */
export const AUTO_MODE_UNCHECKED_REASONS: Record<string, string> = {
  no_check_in_session: "Auto mode の安全確認がこのセッションでは動かないため、Claude Code がツールの呼び出しを断りました。権限モードを替えて送り直してください",
  no_verdict: "Auto mode の安全確認が答えを返さなかったため（障害など）、Claude Code がツールの呼び出しを断りました。少し待って送り直してください",
  nobody_to_ask: "人の承認が要るツールの呼び出しでしたが、聞ける相手がいなかったため、Claude Code が断りました。送り直してください",
};

/** 結果の subtype（失敗の種類）の文 */
export const ERROR_LABELS: Record<string, string> = {
  error_max_turns: "最大ターン数に達しました",
  error_max_budget_usd: "予算上限に達しました",
  error_during_execution: "実行中にエラーが発生しました",
};
