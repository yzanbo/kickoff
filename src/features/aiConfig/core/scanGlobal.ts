// いちばん上の「すべての AI」の欄（~/.config/agents/AGENTS.md とそのフォルダのその他）を組み立てる
import { GLOBAL_ALL_DIR, GLOBAL_ALL_FILE, inferFormat } from "@shared/aiConfig/rules";
import {
  AI_CONFIG_ALL_LABEL,
  AI_CONFIG_SCOPE_LABELS,
  AI_CONFIG_SECTION_ALL,
  type AiConfigEntry,
  type AiConfigSection,
} from "@shared/aiConfig/types";
import type { ProviderId } from "@shared/settings/types";
import { realPathLoose } from "@/foundation/core/system/paths";
import { expandHome, inspectPath, shortenHome, type PathEnv } from "./paths";
import { walkPlaceDir } from "./scanHelpers";
import { buildFileEntry, makeUnmanagedEntry, type ResolvedAllowedFile, type ScanOptions } from "./scanTypes";

/** 「すべての AI」の欄を組み立てる（ファイル・リンク・写し・その他・消したファイルのどれもなければ null） */
export function buildGlobalAllSection(args: {
  opts: ScanOptions;
  env: PathEnv;
  unreadableRel: ReadonlySet<string>;
  reverseLinks: Map<string, Set<ProviderId>>;
  registerAllowed: (resolved: ResolvedAllowedFile, provider: ProviderId | typeof AI_CONFIG_SECTION_ALL) => void;
}): AiConfigSection | null {
  const { opts, env, unreadableRel, reverseLinks, registerAllowed } = args;
  const globalAbs = expandHome(GLOBAL_ALL_FILE, opts.homeDir);
  const globalReal = realPathLoose(globalAbs);
  const globalDirAbs = expandHome(GLOBAL_ALL_DIR, opts.homeDir);
  const globalExists = inspectPath(globalAbs).exists;
  const globalLinkers = [...(reverseLinks.get(globalReal) ?? [])];
  const globalHasSnap = opts.hasSnapshot(globalReal);
  const globalWalked = inspectPath(globalDirAbs).isDir
    ? walkPlaceDir(globalDirAbs, GLOBAL_ALL_DIR, new Set([globalAbs, globalReal]), "user", null)
    : { other: [], otherMore: 0, unmanaged: [] };

  const showGlobalFile = globalExists || globalLinkers.length > 0 || globalHasSnap;
  const emptyManaged = { keys: new Set<string>(), hasOpaqueManaged: false };
  const known: AiConfigEntry[] = [];
  const other: AiConfigEntry[] = [];
  const unmanaged: AiConfigEntry[] = [];

  if (showGlobalFile) {
    const built = buildFileEntry({
      absPath: globalAbs,
      placeScope: "user",
      tier: "known",
      role: "全 AI 共通の指示",
      format: "markdown",
      mergeOnSave: false,
      effect: "new_chat_maybe",
      env,
      managed: emptyManaged,
      opts,
      unreadableRel,
    });
    if (built) {
      built.entry.shared_with = globalLinkers;
      built.resolved.sharedWith = globalLinkers;
      known.push(built.entry);
      registerAllowed(built.resolved, AI_CONFIG_SECTION_ALL);
    }
  }
  for (const item of globalWalked.other) {
    const built = buildFileEntry({
      absPath: item.absPath,
      placeScope: "user",
      tier: "other",
      role: null,
      format: inferFormat(item.absPath),
      mergeOnSave: false,
      effect: "default",
      env,
      managed: emptyManaged,
      opts,
      unreadableRel,
    });
    if (built) {
      other.push(built.entry);
      registerAllowed(built.resolved, AI_CONFIG_SECTION_ALL);
    }
  }
  for (const item of globalWalked.unmanaged) {
    unmanaged.push(makeUnmanagedEntry(item.absPath, `${GLOBAL_ALL_DIR}/${item.name}`, "user", item.isDir, env));
  }

  const globalPrefix = `${GLOBAL_ALL_DIR}/`;
  const listedPaths = new Set([...known.map((e) => e.path), ...other.map((e) => e.path)]);
  const deleted: AiConfigEntry[] = [];
  for (const del of opts.deletedUserEntries()) {
    if (!del.logicalPath.startsWith(globalPrefix) || listedPaths.has(del.logicalPath)) continue;
    const delAbs = expandHome(del.logicalPath, opts.homeDir);
    if (inspectPath(delAbs).exists) continue;
    deleted.push({
      path: del.logicalPath, display_path: del.logicalPath, role: null, format: inferFormat(del.logicalPath),
      scope: "user", tier: "other", exists: false, is_dir: false, too_large: false, read_only: false, symlink: null,
      shared_with: [], unread: false, notices: [], overridden_by_managed: false, merge_on_save: false,
      has_snapshots: !del.isLink, deleted_restorable: true, create_folder_template: null, create_warnings: [],
      remembered_link_target: del.linkTarget ? shortenHome(del.linkTarget, env.homeDir) : null,
    });
  }

  if (!showGlobalFile && globalWalked.other.length === 0 && globalWalked.unmanaged.length === 0 && deleted.length === 0) return null;

  return {
    id: AI_CONFIG_SECTION_ALL,
    label: AI_CONFIG_ALL_LABEL,
    installed: true,
    collapsed: false,
    groups: [{ scope: "user", label: AI_CONFIG_SCOPE_LABELS.user, known, other, other_more: globalWalked.otherMore, unmanaged, deleted }],
  };
}
