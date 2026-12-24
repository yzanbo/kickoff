// chatExpiry が「全」の画面の表（allViews）に出す画面: もうすぐ消えるチャット（URL は #/expiring。左のサイドバーの行は、件数のあるときだけ自分で出す）
import { ClockFading } from "lucide-react";
import { CHAT_EXPIRY_LABEL } from "@shared/chat/expiry";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";

export const EXPIRY_VIEW_ID = "expiring";

export const expiryView: AllViewDef = {
  id: EXPIRY_VIEW_ID,
  label: CHAT_EXPIRY_LABEL,
  reading: ["もうすぐきえるちゃっと", "mousugukieruchatto"],
  words: ["期限", "きげん", "kigen", "削除", "さくじょ", "sakujo", "expiring"],
  icon: ClockFading,
  order: 70,
  defaultShown: false,
  desktopOnly: true,
  ownRow: true,
  Page: lazyPart(() => import("./ExpiryPage").then((m) => ({ default: m.ExpiryPage }))),
};
