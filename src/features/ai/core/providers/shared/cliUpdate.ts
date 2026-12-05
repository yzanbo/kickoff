import fs from "node:fs/promises";
import type { ProviderUpdate } from "@shared/ai/types";
import { cliInstallOf, cliLatestOf, isNewer, type CliInstall, type UpdatableCli } from "@shared/ai/cliUpdates";
import { fetchJson, USER_AGENT } from "@/features/ai/core/providers/shared/http";

/** 最新の版を聞き直すまで（1 日に 1 回まで） */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** 聞けなかったら、この間をあけて聞き直す */
const RETRY_AFTER_FAIL_MS = 60 * 60 * 1000;

interface Checked {
  at: number;
  latest: string | null;
  failed: boolean;
}

/**
 * 利用者が入れた CLI（Codex・Gemini の agy）に新しい版が出ているか（設定の「接続」の AI の欄に、最新の版と上げるコマンドを出す）。
 * 最新の版は入れ方ごとに聞く先が違い（@shared/ai/cliUpdates の CLI_INSTALLS）、入れ方が分からない・聞く先がなければ知らせない。
 * 聞くのは入れ方ごとに 1 日 1 回まで（覚えはメモリだけ）。聞けなければ知らせず、1 時間あけて聞き直す
 */
export class CliUpdateCheck {
  private checked = new Map<string, Checked>();
  private inflight = new Map<string, Promise<string | null>>();

  constructor(
    private readonly cli: UpdatableCli,
    private readonly fetchLatest: (url: string) => Promise<unknown> = (url) => fetchJson(url, { headers: { "User-Agent": USER_AGENT } }),
    private readonly now: () => number = Date.now,
  ) {}

  async of(executable: string, version: string | null): Promise<ProviderUpdate | null> {
    if (!version) return null;
    const install = cliInstallOf(this.cli, await fs.realpath(executable).catch(() => executable));
    if (!install?.latestUrl) return null;
    const latest = await this.latest(install, install.latestUrl);
    return isNewer(latest, version) && latest ? { latest, command: install.command, source: install.label } : null;
  }

  private async latest(install: CliInstall, url: string): Promise<string | null> {
    const prev = this.checked.get(install.id);
    const age = prev ? this.now() - prev.at : Infinity;
    if (prev && age < (prev.failed ? RETRY_AFTER_FAIL_MS : CHECK_EVERY_MS)) return prev.latest;
    const running = this.inflight.get(install.id);
    if (running) return running;
    const job = this.fetchLatest(url).then(
      (body) => {
        const latest = cliLatestOf(body);
        // 読めない答えは聞けなかったのと同じに扱う（前に読めた版は残す）
        this.checked.set(install.id, latest ? { at: this.now(), latest, failed: false } : { at: this.now(), latest: prev?.latest ?? null, failed: true });
        return latest ?? prev?.latest ?? null;
      },
      () => {
        this.checked.set(install.id, { at: this.now(), latest: prev?.latest ?? null, failed: true });
        return prev?.latest ?? null;
      },
    );
    this.inflight.set(install.id, job);
    try {
      return await job;
    } finally {
      this.inflight.delete(install.id);
    }
  }
}
