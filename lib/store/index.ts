import { hasDatabaseConfigured } from '../env.js';
import { MemorySandboxStore } from './memory-store.js';
import { PrismaDataStore } from './prisma-store.js';
import type { AppDataStore } from './types.js';

declare global {
  // eslint-disable-next-line no-var
  var __delliveryStoreInstance: AppDataStore | undefined;
}

export function getStore(): AppDataStore {
  if (globalThis.__delliveryStoreInstance) return globalThis.__delliveryStoreInstance;
  if (hasDatabaseConfigured()) {
    globalThis.__delliveryStoreInstance = new PrismaDataStore();
  } else {
    globalThis.__delliveryStoreInstance = new MemorySandboxStore(true);
  }
  return globalThis.__delliveryStoreInstance;
}

export function setStoreForTesting(store: AppDataStore): void {
  globalThis.__delliveryStoreInstance = store;
}

export type { AppDataStore } from './types.js';
