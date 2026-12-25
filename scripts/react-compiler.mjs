// React Compiler の設定（アプリのビルド electron.vite.config.ts と、画面のテスト vitest.config.ts の両方が読む。片方だけ変わると、テストで動いてもアプリで動かないことがある）

// React Compiler に渡す設定（報告の logger のほか）
export const reactCompilerOptions = {};

// Babel に通さないもの: node_modules（既定）と、文字として読む ?raw（Mermaid・Office の表示の部品など数 MB のスクリプトを、変換せずにそのまま文字にする）
export const reactCompilerExclude = [/[\\/]node_modules[\\/]/, /\?raw$/];
