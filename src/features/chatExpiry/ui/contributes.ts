// chatExpiry が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { allViewContributions } from "@/features/projects/ui";
import { expiryView } from "./expiryView";

// 真ん中の画面「もうすぐ消えるチャット」（URL #/expiring・⌘K の「もうすぐ消えるチャットを開く」）
export const contributes = [...allViewContributions(expiryView)];
