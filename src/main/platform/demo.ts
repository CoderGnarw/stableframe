// Demo adapter: serves the labeled demo dataset through the adapter
// interface. Nothing here reads or changes the real system.

import type {
  CleanupApplyRequest,
  CleanupApplyResult,
  CleanupCategory,
  CleanupRestoreResult,
  CleanupScanResult,
  GameLibraryScan,
  InstallConsent,
  ProgressHandle,
  SystemOverview,
  UpdateCategory,
  UpdateCheckResult,
  UpdateItem,
} from "../../shared/types";
import { DemoEngine, DemoError } from "../../shared/demo/engine";
import type { AdapterCapabilities } from "../../shared/types";
import { AdapterError, type SystemAdapter } from "./types";

export class DemoAdapter implements SystemAdapter {
  readonly id = "demo" as const;
  readonly demo = true;
  private readonly engine: DemoEngine;
  private readonly extraNotes: string[];

  constructor(
    platform: SystemOverview["platform"],
    isOnline: () => boolean,
    extraNotes: string[] = [],
  ) {
    this.engine = new DemoEngine({ platform, isOnline });
    this.extraNotes = extraNotes;
  }

  get capabilities(): AdapterCapabilities {
    const base = this.engine.capabilities();
    return { ...base, notes: [...this.extraNotes, ...base.notes] };
  }

  private map<T>(run: () => Promise<T>): Promise<T> {
    return run().catch((error: unknown) => {
      if (error instanceof DemoError) {
        throw new AdapterError(error.code, error.message);
      }
      throw error;
    });
  }

  getOverview(): Promise<SystemOverview> {
    return this.map(async () => this.engine.getOverview());
  }

  scanGames(handle?: ProgressHandle): Promise<GameLibraryScan> {
    return this.map(() => this.engine.scanGames(handle));
  }

  checkUpdates(categories: UpdateCategory[], handle?: ProgressHandle): Promise<UpdateCheckResult> {
    return this.map(() => this.engine.checkUpdates(categories, handle));
  }

  downloadUpdate(updateId: string, handle?: ProgressHandle): Promise<UpdateItem> {
    return this.map(() => this.engine.downloadUpdate(updateId, handle));
  }

  installUpdate(
    updateId: string,
    consent: InstallConsent,
    handle?: ProgressHandle,
  ): Promise<UpdateItem> {
    return this.map(() => this.engine.installUpdate(updateId, consent, handle));
  }

  getCleanupCategories(): CleanupCategory[] {
    return this.engine.getCleanupCategories();
  }

  scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult> {
    return this.map(() => this.engine.scanCleanup(categoryIds, excludedPaths, handle));
  }

  applyCleanup(request: CleanupApplyRequest, handle?: ProgressHandle): Promise<CleanupApplyResult> {
    return this.map(() => this.engine.applyCleanup(request, handle));
  }

  restoreCleanup(batchId: string): Promise<CleanupRestoreResult> {
    return this.map(() => this.engine.restoreCleanup(batchId));
  }
}
