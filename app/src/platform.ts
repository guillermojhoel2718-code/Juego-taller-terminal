import type { SavedRecords } from './types';

const STORAGE_KEY = 'plaza_escapada_san_luis_records_v1';
const memStore = new Map<string, string>();

const DEFAULT_RECORDS: SavedRecords = {
  bestScore: 0,
  bestDistance: 0,
  paletteIndex: 0,
};

function safeLocalGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memStore.get(key) ?? null;
  }
}

function safeLocalSet(key: string, value: string): void {
  memStore.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignorar SecurityError en contextos sin acceso a localStorage
  }
}

export async function loadRecords(): Promise<SavedRecords> {
  const raw = safeLocalGet(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<SavedRecords>;
      return {
        bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
        bestDistance: typeof parsed.bestDistance === 'number' ? parsed.bestDistance : 0,
        paletteIndex: typeof parsed.paletteIndex === 'number' ? parsed.paletteIndex : 0,
      };
    } catch {
      return { ...DEFAULT_RECORDS };
    }
  }
  return { ...DEFAULT_RECORDS };
}

export function saveRecords(records: SavedRecords): void {
  const payload: SavedRecords = {
    bestScore: Math.floor(records.bestScore),
    bestDistance: Math.floor(records.bestDistance),
    paletteIndex: records.paletteIndex,
  };
  safeLocalSet(STORAGE_KEY, JSON.stringify(payload));
}
