// 読み方の決まりの表とディスクの実物から AI の設定の一覧を組み立てる（①表・②その他・③たたむもの・リンク・優先の知らせ）
import path from "node:path";
import {
  AI_CONFIG_RULES,
  INSTRUCTION_PROVIDERS,
  PROJECT_AI_DIRS,
  PROVIDER_HOME_DIRS,
  PROVIDER_USER_WALK_DIRS,
  inferFormat,
  type AiConfigRule,
} from "@shared/aiConfig/rules";
import {
  AI_CONFIG_SCOPES,
  AI_CONFIG_SCOPE_LABELS,
  AI_CONFIG_SECTION_ALL,
  type AiConfigEntry,
  type AiConfigScope,
  type AiConfigScopeGroup,
  type AiConfigSection,
} from "@shared/aiConfig/types";
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { scanWorkplace } from "@/features/projectTrust/core/index";
import { realPathLoose, toApiPath } from "@/foundation/core/system/paths";
import { expandHome, inspectPath, isInHomeAiPlace, shortenHome, toAbsPath, toLogicalPath, type PathEnv } from "./paths";
import { buildGlobalAllSection } from "./scanGlobal";
import {
  claudeReadsBothInstructions,
  collectManagedKeys,
  findNestedInstructions,
  readDirGlob,
  readDirSorted,
  walkPlaceDir,
} from "./scanHelpers";
import {
  buildFileEntry,
  isTrustTriggerPath,
  makeUnmanagedEntry,
  type ResolvedAllowedFile,
  type ScanOptions,
  type ScanResult,
} from "./scanTypes";

export type { ResolvedAllowedFile, ScanOptions, ScanResult } from "./scanTypes";

/** AI ごとの欄を出すか判定する（CLI がある、または専用のホーム置き場フォルダがある） */
function visibleProvidersOf(opts: ScanOptions): { id: ProviderId; installed: boolean; collapsed: boolean }[] {
  const out: { id: ProviderId; installed: boolean; collapsed: boolean }[] = [];
  for (const id of PROVIDER_IDS) {
    const installed = opts.installedProviders[id] === true;
    const hasHomeDir = PROVIDER_HOME_DIRS[id].some((d) => inspectPath(expandHome(d, opts.homeDir)).isDir);
    if (!installed && !hasHomeDir) continue;
    out.push({ id, installed, collapsed: !installed && hasHomeDir });
  }
  return out;
}

/** 読み方の決まりの表とディスクの実物から一覧を組み立てる */
export function scanAiConfig(opts: ScanOptions): ScanResult {
  const env: PathEnv = { homeDir: opts.homeDir, workdir: opts.isCommon ? null : opts.workdir, dataDir: opts.dataDir };
  const visible = visibleProvidersOf(opts);
  const unreadableRel = new Set(env.workdir ? scanWorkplace(env.workdir).unreadable : []);
  const nestedInstructions = env.workdir ? findNestedInstructions(env.workdir, opts.gitIgnoredDirs) : [];
  const claudeReadsBoth = claudeReadsBothInstructions(env);
  const hasRootClaudeMd = env.workdir
    ? inspectPath(path.join(env.workdir, "CLAUDE.md")).exists || inspectPath(path.join(env.workdir, ".claude", "CLAUDE.md")).exists
    : false;
  const hasRootAgentsMd = env.workdir ? inspectPath(path.join(env.workdir, "AGENTS.md")).exists : false;
  const hasRootAgentsOverride = env.workdir ? inspectPath(path.join(env.workdir, "AGENTS.override.md")).exists : false;
  const hasUserAgentsOverride = inspectPath(expandHome("~/.codex/AGENTS.override.md", opts.homeDir)).exists;

  const allowedByPath = new Map<string, ResolvedAllowedFile>();
  const allowedByReal = new Map<string, ResolvedAllowedFile>();
  const reverseLinks = new Map<string, Set<ProviderId>>();
  const readersByReal = new Map<string, Set<ProviderId>>();
  const entryRefs: { provider: ProviderId; realPath: string; entry: AiConfigEntry; resolved: ResolvedAllowedFile }[] = [];

  const registerAllowed = (resolved: ResolvedAllowedFile, provider: ProviderId | typeof AI_CONFIG_SECTION_ALL) => {
    resolved.provider = provider;
    if (!allowedByPath.has(resolved.logicalPath)) allowedByPath.set(resolved.logicalPath, resolved);
    const prev = allowedByReal.get(resolved.realPath);
    const rank = (s: AiConfigScope) => (s === "managed" ? 3 : s === "user" ? 2 : 1);
    if (!prev || rank(resolved.scope) > rank(prev.scope)) allowedByReal.set(resolved.realPath, resolved);
  };

  const trackReader = (provider: ProviderId, realPath: string, entry: AiConfigEntry, resolved: ResolvedAllowedFile) => {
    if (entry.exists || entry.symlink) {
      const set = readersByReal.get(realPath) ?? new Set<ProviderId>();
      set.add(provider);
      readersByReal.set(realPath, set);
    }
    if (entry.symlink) {
      const linkers = reverseLinks.get(realPath) ?? new Set<ProviderId>();
      linkers.add(provider);
      reverseLinks.set(realPath, linkers);
    }
    entryRefs.push({ provider, realPath, entry, resolved });
  };

  const sections: AiConfigSection[] = [];

  for (const { id: provider, installed, collapsed } of visible) {
    const managed = collectManagedKeys(provider);
    const groups: AiConfigScopeGroup[] = [];

    for (const scope of AI_CONFIG_SCOPES) {
      if (scope === "project" && !env.workdir) continue;
      const known: AiConfigEntry[] = [];
      const other: AiConfigEntry[] = [];
      const unmanaged: AiConfigEntry[] = [];
      const deleted: AiConfigEntry[] = [];
      let otherMore = 0;
      const knownInGroup = new Set<string>();

      const addRuleEntry = (rule: AiConfigRule, absPath: string) => {
        const built = buildFileEntry({
          absPath,
          placeScope: scope,
          tier: "known",
          role: rule.role,
          format: rule.format,
          mergeOnSave: rule.mergeOnSave === true,
          effect: rule.effect,
          env,
          managed,
          opts,
          unreadableRel,
        });
        if (!built) return;
        const { entry, resolved, realPath } = built;
        if (provider === "claude" && scope === "project") {
          if (entry.path === "AGENTS.md" && hasRootClaudeMd && !claudeReadsBoth) {
            entry.unread = true;
            entry.notices.push("CLAUDE.md があるため Claude には読まれません");
            resolved.notices.push("CLAUDE.md があるため Claude には読まれません");
          }
          if (entry.path === "CLAUDE.md" && !entry.exists && hasRootAgentsMd && !claudeReadsBoth) {
            entry.create_warnings.push("作ると Claude は AGENTS.md を読まなくなります");
          }
        }
        if (provider === "codex" && ((scope === "project" && entry.path === "AGENTS.md" && hasRootAgentsOverride) || (scope === "user" && entry.path === "~/.codex/AGENTS.md" && hasUserAgentsOverride))) {
          entry.unread = true;
          entry.notices.push("AGENTS.override.md が優先されるため読まれません");
        }
        known.push(entry);
        knownInGroup.add(absPath);
        knownInGroup.add(realPath);
        registerAllowed(resolved, provider);
        trackReader(provider, realPath, entry, resolved);
      };

      for (const rule of AI_CONFIG_RULES) {
        if (rule.provider !== provider || rule.scope !== scope) continue;
        const baseAbs = toAbsPath(rule.path, env);
        if (!baseAbs) continue;
        if (rule.kind === "file") {
          const keep = inspectPath(baseAbs).exists || opts.hasSnapshot(realPathLoose(baseAbs)) || opts.rememberedLink(baseAbs) !== null;
          if (!keep && (scope === "managed" || rule.showWhenMissing === false)) continue;
          addRuleEntry(rule, baseAbs);
        } else if (rule.kind === "dir_glob") {
          for (const fileAbs of readDirGlob(baseAbs, rule.ext, rule.recursive === true)) {
            addRuleEntry(rule, fileAbs);
          }
        } else if (rule.kind === "skill_dir") {
          for (const item of readDirSorted(baseAbs)) {
            const skillFile = path.join(baseAbs, item.name, "SKILL.md");
            if (inspectPath(path.join(baseAbs, item.name)).isDir && inspectPath(skillFile).exists) addRuleEntry(rule, skillFile);
          }
          if (scope !== "managed" && rule.folderCreateLabel) {
            const dirLogical = toLogicalPath(baseAbs, scope, env);
            known.push({
              path: dirLogical, display_path: dirLogical, role: rule.role, format: rule.format, scope, tier: "known",
              exists: false, is_dir: true, too_large: false, read_only: false, symlink: null, shared_with: [], unread: false,
              notices: [], overridden_by_managed: false, merge_on_save: false, has_snapshots: false, deleted_restorable: false,
              create_folder_template: { dir: dirLogical, child_file: "SKILL.md", label: rule.folderCreateLabel },
              create_warnings: scope === "project" && opts.trustState === null && isTrustTriggerPath(dirLogical) ? ["作ると、次に送るときに信頼の確かめが出ます"] : [],
              remembered_link_target: null,
            });
          }
        }
      }

      if (scope === "project" && env.workdir) {
        for (const nested of nestedInstructions) {
          if (!INSTRUCTION_PROVIDERS[nested.fileName].includes(provider)) continue;
          const abs = path.join(env.workdir, nested.relPath);
          const built = buildFileEntry({
            absPath: abs, placeScope: "project", tier: "known", role: "フォルダの指示", format: "markdown",
            mergeOnSave: false, effect: provider === "gemini" ? "next_send" : "new_chat_maybe", env, managed, opts, unreadableRel,
          });
          if (!built) continue;
          known.push(built.entry);
          knownInGroup.add(abs);
          registerAllowed(built.resolved, provider);
          trackReader(provider, built.realPath, built.entry, built.resolved);
        }
      }

      const placeKeys = scope === "user" ? PROVIDER_USER_WALK_DIRS[provider] : scope === "project" ? PROJECT_AI_DIRS[provider] : [];
      for (const placeKey of placeKeys) {
        const placeAbs = toAbsPath(placeKey, env);
        if (!placeAbs || !inspectPath(placeAbs).isDir) continue;
        if (scope === "project" && isInHomeAiPlace(placeAbs, env.homeDir)) continue;
        const walked = walkPlaceDir(placeAbs, placeKey, knownInGroup, scope, env.workdir);
        otherMore += walked.otherMore;
        for (const item of walked.other) {
          const built = buildFileEntry({
            absPath: item.absPath, placeScope: scope, tier: "other", role: null, format: inferFormat(item.absPath),
            mergeOnSave: false, effect: "default", env, managed, opts, unreadableRel,
          });
          if (!built) continue;
          other.push(built.entry);
          registerAllowed(built.resolved, provider);
          trackReader(provider, built.realPath, built.entry, built.resolved);
        }
        for (const item of walked.unmanaged) {
          unmanaged.push(makeUnmanagedEntry(item.absPath, `${placeKey}/${item.name}`, scope, item.isDir, env));
        }
      }

      if (scope === "user") {
        const homePrefixes = PROVIDER_USER_WALK_DIRS[provider].map((d) => `${d}/`);
        const listedPaths = new Set([...known.map((e) => e.path), ...other.map((e) => e.path)]);
        for (const del of opts.deletedUserEntries()) {
          if (!homePrefixes.some((p) => del.logicalPath.startsWith(p))) continue;
          const delAbs = toAbsPath(del.logicalPath, env);
          if (!delAbs || listedPaths.has(del.logicalPath) || knownInGroup.has(delAbs) || inspectPath(delAbs).exists) continue;
          deleted.push({
            path: del.logicalPath, display_path: del.logicalPath, role: null, format: inferFormat(del.logicalPath),
            scope: "user", tier: "other", exists: false, is_dir: false, too_large: false, read_only: false, symlink: null,
            shared_with: [], unread: false, notices: [], overridden_by_managed: false, merge_on_save: false,
            has_snapshots: !del.isLink, deleted_restorable: true, create_folder_template: null, create_warnings: [],
            remembered_link_target: del.linkTarget ? shortenHome(del.linkTarget, env.homeDir) : null,
          });
        }
      }

      if (scope === "managed" && known.length === 0) continue;
      groups.push({ scope, label: AI_CONFIG_SCOPE_LABELS[scope], known, other, other_more: otherMore, unmanaged, deleted });
    }
    sections.push({ id: provider, label: PROVIDER_LABELS[provider], installed, collapsed, groups });
  }

  for (const item of entryRefs) {
    const readers = readersByReal.get(item.realPath);
    if (!readers) continue;
    const others = [...readers].filter((p) => p !== item.provider);
    item.entry.shared_with = others;
    item.resolved.sharedWith = others;
  }

  const globalSec = buildGlobalAllSection({ opts, env, unreadableRel, reverseLinks, registerAllowed });
  if (globalSec) sections.unshift(globalSec);

  return {
    list: { sections, worktree: opts.worktree, is_common: opts.isCommon, busy_chats: opts.busyChats },
    allowedByPath,
    allowedByReal,
    reverseLinks,
  };
}

/** 要求されたパス（相対・~/…・絶対パス）を一覧の受け付け集合へ引く */
export function resolveRequestedConfig(scan: ScanResult, rawPath: string, env: PathEnv): ResolvedAllowedFile | null {
  const normalized = toApiPath(rawPath.trim());
  if (!normalized) return null;
  const direct = scan.allowedByPath.get(normalized);
  if (direct) return direct;
  const abs = toAbsPath(normalized, env);
  if (!abs) return null;
  return scan.allowedByReal.get(realPathLoose(abs)) ?? null;
}
