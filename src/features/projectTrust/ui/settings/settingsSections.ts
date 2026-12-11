// projectTrust がプロジェクトの設定（設定の節 scope: "project"）に出す節: 信頼（状態・取り消す・覚えた MCP の答え・見つけたもの。共通は信頼を決めないので出さない）
import { ShieldCheck } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { TrustSection } from "./TrustSection";

export const projectTrustSection: SettingsSectionDef = { id: "trust", scope: "project", label: "信頼", icon: ShieldCheck, order: 35, Component: TrustSection };
