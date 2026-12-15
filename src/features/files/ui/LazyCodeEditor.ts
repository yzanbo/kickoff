// 編集の部品（Monaco）の遅延読み込みの入口（初期バンドルに Monaco を入れない。FileView と上の機能が同じ入口を使う）
import { lazy } from "react";

export type { CodeEditorProps, MonacoEditorInstance, MonacoTextModel } from "./CodeEditor";

export const CodeEditor = lazy(() => import("./CodeEditor"));
