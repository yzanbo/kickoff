// OpenAI の文字起こしのモデルの候補と既定（設定・画面と、開発用のスクリプト scripts/check-agent-updates.mjs で共通）。
// スクリプトが Node でそのまま読む（型を取り除いて動かす）ので、ほかのファイルを import しない・型の注釈で消せる書き方だけにする

/** OpenAI の文字起こしのモデルの候補（互換のサーバーでは、ほかの名前も入れられる） */
export const OPENAI_TRANSCRIBE_MODELS = ["gpt-transcribe"] as const;

/** OpenAI の文字起こしの既定のモデル（互換のサーバーの名前も入れられるので型は string のまま） */
export const OPENAI_TRANSCRIBE_DEFAULT_MODEL: string = "gpt-transcribe";
