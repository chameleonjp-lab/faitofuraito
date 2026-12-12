import type { GameMode } from './types';

/** Supabase public project configuration. The publishable key is intended for browser use. */
export const SUPABASE_URL = 'https://mlpnjgezrnhdxsxolyzj.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_drzcy0v97knU6FgjqSgBHw_0A9XPdFM';

export const RANKING_RELEASE = 'faitofuraito-20260929-02';
export const RANKING_CLIENT_VERSION = 'faitofuraito-web-20260929-02';
export const RANKING_CANONICAL_URL = 'https://chameleonjp-lab.github.io/faitofuraito/';
export const PLAYER_NAME_STORAGE_KEY = 'faitofuraito.player-name.v1';
export const RANKING_PENDING_STORAGE_KEY = 'faitofuraito.ranking-pending.v1';
export const RANKING_QUARANTINE_STORAGE_KEY = 'faitofuraito.ranking-pending-quarantine.v1';
export const RANKING_TIMEOUT_MS = 8_000;
export const RANKING_MAX_SCORE = 2_147_483_647;
const POSTGRES_INT4_MAX = 2_147_483_647;

export type RankingMode = GameMode;

export const RANKING_MODES: Readonly<Record<RankingMode, { readonly slug: string; readonly title: string }>> = Object.freeze({
  normal: Object.freeze({ slug: 'faitofuraito_normal', title: 'ノーマル' }),
  easy: Object.freeze({ slug: 'faitofuraito_easy', title: 'イージー' }),
});

export type RankingOperation =
  | 'start_game_play_v1'
  | 'start_faitofuraito_guest_play_v1'
  | 'finish_game_play_v1'
  | 'submit_score_idempotent_v1'
  | 'get_best_score_ranking';

export interface RankingDiagnostic {
  operation: RankingOperation;
  httpStatus: number | null;
  serverCode: string | null;
  gameSlug: string | null;
  clientVersion: string;
  release: string;
  startId?: string;
  playId?: string;
  submissionId?: string;
  occurredAt: string;
}

export interface RankingPlayHandle {
  readonly id: string;
  readonly startId: string;
  readonly mode: RankingMode;
  readonly displayName: string | null;
  readonly ranked: boolean;
}

export type RankingFailurePhase = 'start' | 'finish' | 'submit';
export type RankingStatus = RankingPlayStatus;

export type RankingPlayStatus =
  | { state: 'queued'; ranked: boolean; phase: 'start' | 'finish' | 'submit'; localPlayUnrecorded: true }
  | { state: 'starting'; ranked: boolean; phase: RankingFailurePhase; localPlayUnrecorded: false }
  | { state: 'started'; ranked: boolean; phase: 'finish' | null; localPlayUnrecorded: false }
  | { state: 'retryable_failed'; ranked: boolean; phase: RankingFailurePhase; localPlayUnrecorded: boolean; diagnostic: RankingDiagnostic }
  | { state: 'permanent_failed'; ranked: boolean; phase: RankingFailurePhase; localPlayUnrecorded: boolean; diagnostic: RankingDiagnostic }
  | { state: 'submitted'; ranked: true; phase: null; localPlayUnrecorded: false; playId: string; submissionId: string; isFirstPlay: boolean; isNewBest: boolean }
  | { state: 'unranked'; ranked: false; phase: null; localPlayUnrecorded: false; reason: 'anonymous' | 'invalid_name' | 'retired'; counted: boolean; playId?: string }
  | { state: 'local_unrecorded'; ranked: boolean; phase: 'start' | 'finish'; localPlayUnrecorded: true; reason: 'storage_unavailable' | 'invalid_name' };

export interface RankingPendingEntry {
  handle: RankingPlayHandle;
  hasResult: boolean;
  status: RankingPlayStatus;
}

export interface RankingPendingStatus {
  pendingCount: number;
  resultCount: number;
  startCount: number;
  retryableCount: number;
  incompleteCount: number;
  hasPendingResults: boolean;
  hasPendingStarts: boolean;
  storageAvailable: boolean;
  quarantinedCount: number;
  quarantineCopyFailed: boolean;
  payloadConflict: boolean;
  entries: RankingPendingEntry[];
}

export interface RankingServiceSnapshot {
  pending: RankingPendingStatus;
}

export interface RankingFinishInput {
  /** This game has no victory state; all completed games are recorded as game_over. */
  resultType: 'game_over' | 'retire';
  /** The exact integer already displayed by the game. It is never clamped or rewritten. */
  score: number;
}

export interface RankingRow {
  rank_no: number;
  display_name: string;
  first_score: number;
  best_score: number;
  play_count: number;
  updated_at: string | null;
}

export type RankingFetchResult =
  | { state: 'ready'; rows: RankingRow[]; fetchedAt: string }
  | { state: 'retryable_failed' | 'permanent_failed'; rows: []; diagnostic: RankingDiagnostic };

export interface StagedGuestStartRoute {
  accepts(mode: RankingMode): boolean;
  record(entry: {startId:string;gameSlug:string;clientVersion:string;startedAt:number}): Promise<boolean>;
  isCounted(id: string): Promise<boolean>;
}
export interface RankingServiceOptions {
  stagedGuestStart?: StagedGuestStartRoute;
  fetch?: typeof fetch;
  storage?: StorageLike | null;
  idFactory?: () => string;
  now?: () => Date;
  timeoutMs?: number;
  supabaseUrl?: string;
  publishableKey?: string;
  /** False is useful for deterministic tests; the exported browser singleton retries on load. */
  autoRetryPending?: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface FrozenResult {
  resultType: 'game_over' | 'retire';
  score: number;
  reachedWave: 1;
  submissionId: string;
}

interface StoredPlay {
  schema: 1;
  id: string;
  startId: string;
  mode: RankingMode;
  gameSlug: string;
  clientVersion: string;
  displayName: string | null;
  guestReason: 'anonymous' | 'invalid_name' | null;
  playId: string | null;
  result: FrozenResult | null;
  finishConfirmed: boolean;
  guestRetryNotBefore?: number;
  lastFailure: { phase: RankingFailurePhase; status: 'retryable_failed' | 'permanent_failed'; diagnostic: RankingDiagnostic } | null;
}

interface RpcSuccess<T> {
  ok: true;
  data: T;
}

interface RpcFailure {
  ok: false;
  status: 'retryable_failed' | 'permanent_failed';
  diagnostic: RankingDiagnostic;
  retryAfterMs?: number;
}

type RpcResult<T> = RpcSuccess<T> | RpcFailure;

class PayloadConflictError extends Error {
  constructor() { super('a persisted UUID is bound to a different immutable play payload'); }
}

interface RankingService {
  beginPlay(input: { mode: RankingMode; displayName?: string | null }): RankingPlayHandle;
  finishPlay(handle: RankingPlayHandle, input: RankingFinishInput): Promise<RankingPlayStatus>;
  retryPending(options?: { includePermanent?: boolean }): Promise<RankingPendingStatus>;
  getPlayStatus(handle: RankingPlayHandle | string): RankingPlayStatus | null;
  getPendingStatus(): RankingPendingStatus;
  subscribe(listener: (snapshot: RankingServiceSnapshot) => void): () => void;
  fetchBestRanking(mode: RankingMode, limit?: number): Promise<RankingFetchResult>;
}

const RPC_OPERATIONS = new Set<RankingOperation>([
  'start_game_play_v1',
  'start_faitofuraito_guest_play_v1',
  'finish_game_play_v1',
  'submit_score_idempotent_v1',
  'get_best_score_ranking',
]);

/** Trims once and counts Unicode code points, matching PostgreSQL char_length. */
export function normalizePlayerName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (!name || [...name].length > 20) return null;
  return name;
}

/** Empty names mean anonymous play. Invalid non-empty names are safely counted as guests, never ranked. */
function getNameDisposition(value: unknown): { displayName: string | null; reason: 'anonymous' | 'invalid_name' | null } {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    return { displayName: null, reason: 'anonymous' };
  }
  const displayName = normalizePlayerName(value);
  return displayName
    ? { displayName, reason: null }
    : { displayName: null, reason: 'invalid_name' };
}

function getLocalStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function uuidV4(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function safeCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(code) ? code : null;
}

function anonymousRetryDelay(header: string | null | undefined, nowMs: number): number | undefined {
  const value = header?.trim();
  if (!value) return;
  const date = /^(?:[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT|[A-Za-z]+, \d{2}-[A-Za-z]{3}-\d{2} \d{2}:\d{2}:\d{2} GMT|[A-Za-z]{3} [A-Za-z]{3} {1,2}\d{1,2} \d{2}:\d{2}:\d{2} \d{4})$/;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 :
    date.test(value) ? Date.parse(value.endsWith(' GMT') ? value : value + ' GMT') - nowMs : NaN;
  if (Number.isFinite(delay) && delay > 0) return Math.min(3_600_000,delay);
}

function classifyHttpFailure(status: number, code: string | null, serverMessage: string): 'retryable_failed' | 'permanent_failed' {
  if ([408, 425, 429].includes(status) || status >= 500) return 'retryable_failed';
  const hint = `${code ?? ''} ${serverMessage}`.toLowerCase();
  if (/rate.?limit|too many|temporar|try again|timeout|unavailable|game_not_available|inactive_game|not_active/.test(hint)) return 'retryable_failed';
  return 'permanent_failed';
}

function isRetryableReason(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return /rate.?limit|too many|temporar|try again|timeout|unavailable|busy|game_not_available|inactive_game|not_active/i.test(value);
}

function makeDiagnostic(
  operation: RankingOperation,
  context: Partial<Pick<RankingDiagnostic, 'gameSlug' | 'startId' | 'playId' | 'submissionId'>>,
  now: () => Date,
  httpStatus: number | null,
  serverCode: string | null,
): RankingDiagnostic {
  return {
    operation,
    httpStatus,
    serverCode,
    gameSlug: context.gameSlug ?? null,
    clientVersion: RANKING_CLIENT_VERSION,
    release: RANKING_RELEASE,
    ...(context.startId ? { startId: context.startId } : {}),
    ...(context.playId ? { playId: context.playId } : {}),
    ...(context.submissionId ? { submissionId: context.submissionId } : {}),
    occurredAt: now().toISOString(),
  };
}

function validateStoredPlay(value: unknown): value is StoredPlay {
  if (!isRecord(value) || value.schema !== 1 || !isUuid(value.id) || value.id !== value.startId) return false;
  if (value.mode !== 'normal' && value.mode !== 'easy') return false;
  const mode = value.mode as RankingMode;
  if (value.gameSlug !== RANKING_MODES[mode].slug || value.clientVersion !== RANKING_CLIENT_VERSION) return false;
  if (value.displayName !== null && normalizePlayerName(value.displayName) !== value.displayName) return false;
  if (value.guestReason !== null && value.guestReason !== 'anonymous' && value.guestReason !== 'invalid_name') return false;
  if ((value.displayName === null) !== (value.guestReason !== null)) return false;
  if (value.playId !== null && !isUuid(value.playId)) return false;
  if (typeof value.finishConfirmed !== 'boolean') return false;
  if (value.guestRetryNotBefore !== undefined && (value.displayName !== null || !Number.isSafeInteger(value.guestRetryNotBefore) || Number(value.guestRetryNotBefore) < 0)) return false;
  if (value.lastFailure !== null) {
    if (!isRecord(value.lastFailure) || !['start', 'finish', 'submit'].includes(String(value.lastFailure.phase))) return false;
    if (!['retryable_failed', 'permanent_failed'].includes(String(value.lastFailure.status))) return false;
    if (!isRecord(value.lastFailure.diagnostic) || !RPC_OPERATIONS.has(value.lastFailure.diagnostic.operation as RankingOperation)) return false;
  }
  if (value.result === null) return true;
  if (!isRecord(value.result) || !['game_over', 'retire'].includes(String(value.result.resultType))) return false;
  if (!isIntegerInRange(value.result.score, 0, RANKING_MAX_SCORE) || value.result.reachedWave !== 1 || !isUuid(value.result.submissionId)) return false;
  if (value.displayName === null) return false;
  return true;
}

export function isRetryableStatus(status: RankingPlayStatus): boolean {
  // A failed local write still leaves the original play/result in the memory queue.
  // processEntry must persist it successfully before making any network write.
  return status.state === 'retryable_failed' || status.state === 'queued' || status.state === 'local_unrecorded';
}

export function createRankingService(options: RankingServiceOptions = {}): RankingService {
  const storage = Object.prototype.hasOwnProperty.call(options, 'storage') ? options.storage ?? null : getLocalStorage();
  const fetchImpl = options.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
  const idFactory = options.idFactory ?? uuidV4;
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? RANKING_TIMEOUT_MS;
  const supabaseUrl = (options.supabaseUrl ?? SUPABASE_URL).replace(/\/$/, '');
  const publishableKey = options.publishableKey ?? SUPABASE_PUBLISHABLE_KEY;
  let queue: StoredPlay[] = [];
  let storageAvailable = Boolean(storage);
  let storageCorrupt = false;
  let quarantinedCount = 0;
  let quarantineCopyFailed = false;
  let payloadConflict = false;
  const statuses = new Map<string, RankingPlayStatus>();
  const listeners = new Set<(snapshot: RankingServiceSnapshot) => void>();
  const processors = new Map<string, Promise<RankingPlayStatus>>();
  const restoredIncomplete = new Set<string>();
  const stagedGuestIds = new Map<string, 'anonymous' | 'invalid_name'>();

  function inspectStoredQueue(value: unknown): { entries: StoredPlay[]; invalidIndexes: number[]; invalidItems: unknown[] } | null {
    if (!Array.isArray(value)) return null;
    const byId = new Map<string, StoredPlay>();
    const invalidIndexes: number[] = [];
    const invalidItems: unknown[] = [];
    value.forEach((candidate, index) => {
      if (!validateStoredPlay(candidate)) {
        invalidIndexes.push(index);
        invalidItems.push(candidate);
        return;
      }
      try {
        byId.set(candidate.id, mergePlay(byId.get(candidate.id), candidate));
      } catch {
        invalidIndexes.push(index);
        invalidItems.push(candidate);
      }
    });
    return { entries: [...byId.values()], invalidIndexes, invalidItems };
  }

  function backupCorruptItems(raw: string, inspection: { invalidIndexes: number[]; invalidItems: unknown[] }): boolean {
    if (!storage || inspection.invalidIndexes.length === 0) return true;
    try {
      const oldRaw = storage.getItem(RANKING_QUARANTINE_STORAGE_KEY);
      const oldValue: unknown = oldRaw === null ? [] : JSON.parse(oldRaw);
      if (!Array.isArray(oldValue) || oldValue.some(item => !isRecord(item) || item.version !== 1 || typeof item.raw !== 'string' || !Array.isArray(item.invalidIndexes))) {
        quarantineCopyFailed = true;
        storageAvailable = false;
        return false;
      }
      const invalidEntries = inspection.invalidItems.map(item => JSON.stringify(item));
      const alreadyBackedUp = oldValue.some(item =>
        JSON.stringify(item.invalidIndexes) === JSON.stringify(inspection.invalidIndexes)
        && JSON.stringify(item.invalidEntries) === JSON.stringify(invalidEntries));
      if (!alreadyBackedUp) {
        const record = {
          version: 1,
          sourceKey: RANKING_PENDING_STORAGE_KEY,
          raw,
          invalidIndexes: inspection.invalidIndexes,
          invalidEntries,
        };
        storage.setItem(RANKING_QUARANTINE_STORAGE_KEY, JSON.stringify([...oldValue, record]));
      }
      quarantinedCount = inspection.invalidIndexes.length;
      quarantineCopyFailed = false;
      return true;
    } catch {
      quarantineCopyFailed = true;
      storageAvailable = false;
      return false;
    }
  }

  function nextUniqueId(): string {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const candidate = idFactory();
      if (!isUuid(candidate)) throw new TypeError('The ranking ID factory must return a UUID');
      if (!statuses.has(candidate) && !queue.some(entry => entry.id === candidate)) return candidate;
    }
    const fallback = uuidV4();
    if (!statuses.has(fallback) && !queue.some(entry => entry.id === fallback)) return fallback;
    throw new TypeError('Could not allocate a unique ranking identifier');
  }

  if (storage) {
    try {
      const raw = storage.getItem(RANKING_PENDING_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        const inspected = inspectStoredQueue(parsed);
        if (!inspected) {
          storageAvailable = false;
          storageCorrupt = true;
        } else {
          queue = inspected.entries;
          if (inspected.invalidIndexes.length > 0 && !backupCorruptItems(raw, inspected)) storageAvailable = false;
          for (const entry of queue) {
            if (!entry.result) restoredIncomplete.add(entry.id);
            const phase: RankingFailurePhase = entry.result ? (entry.finishConfirmed ? 'submit' : 'finish') : 'start';
            const status: RankingPlayStatus = entry.lastFailure
              ? {
                  state: entry.lastFailure.status,
                  ranked: entry.displayName !== null,
                  phase: entry.lastFailure.phase,
                  localPlayUnrecorded: entry.lastFailure.phase === 'start' && !entry.playId,
                  diagnostic: entry.lastFailure.diagnostic,
                }
              : { state: 'queued', ranked: entry.displayName !== null, phase, localPlayUnrecorded: true };
            statuses.set(entry.id, status);
          }
        }
      }
    } catch {
      storageAvailable = false;
      storageCorrupt = true;
    }
  }

  function makeHandle(entry: StoredPlay): RankingPlayHandle {
    return Object.freeze({
      id: entry.id,
      startId: entry.startId,
      mode: entry.mode,
      displayName: entry.displayName,
      ranked: entry.displayName !== null,
    });
  }

  function statusFor(entry: StoredPlay): RankingPlayStatus {
    return statuses.get(entry.id) ?? {
      state: 'queued',
      ranked: entry.displayName !== null,
      phase: entry.result ? (entry.finishConfirmed ? 'submit' : 'finish') : 'start',
      localPlayUnrecorded: true,
    };
  }

  function publish(): void {
    const snapshot = { pending: getPendingStatus() };
    for (const listener of listeners) {
      try { listener(snapshot); } catch { /* A UI observer must never stop the game or ranking queue. */ }
    }
  }

  function setStatus(id: string, status: RankingPlayStatus): void {
    statuses.set(id, status);
    publish();
  }

  function mergePlay(current: StoredPlay | undefined, incoming: StoredPlay): StoredPlay {
    if (!current) return incoming;
    const sameIdentity = current.id === incoming.id
      && current.startId === incoming.startId
      && current.mode === incoming.mode
      && current.gameSlug === incoming.gameSlug
      && current.clientVersion === incoming.clientVersion
      && current.displayName === incoming.displayName
      && current.guestReason === incoming.guestReason;
    if (!sameIdentity) throw new PayloadConflictError();
    if (current.playId && incoming.playId && current.playId !== incoming.playId) throw new PayloadConflictError();
    if (current.result && incoming.result && (
      current.result.resultType !== incoming.result.resultType
      || current.result.score !== incoming.result.score
      || current.result.reachedWave !== incoming.result.reachedWave
      || current.result.submissionId !== incoming.result.submissionId
    )) throw new PayloadConflictError();
    // A result is frozen once. If another tab froze it first, keep those exact IDs and values.
    return {
      ...current,
      ...incoming,
      result: current.result ?? incoming.result,
      playId: current.playId ?? incoming.playId,
      finishConfirmed: current.finishConfirmed || incoming.finishConfirmed,
      ...(incoming.displayName === null ? {guestRetryNotBefore: Math.max(current.guestRetryNotBefore ?? 0,incoming.guestRetryNotBefore ?? 0)} : {}),
      lastFailure: incoming.lastFailure ?? current.lastFailure,
    };
  }

  function persist(nextQueue: StoredPlay[], removeIds: string[] = []): boolean {
    if (!storage || storageCorrupt) {
      storageAvailable = false;
      return false;
    }
    try {
      const byId = new Map<string, StoredPlay>();
      const diskRaw = storage.getItem(RANKING_PENDING_STORAGE_KEY);
      let invalidDiskItems: unknown[] = [];
      if (diskRaw) {
        const diskParsed: unknown = JSON.parse(diskRaw);
        const inspected = inspectStoredQueue(diskParsed);
        if (!inspected) {
          storageAvailable = false;
          storageCorrupt = true;
          return false;
        }
        if (inspected.invalidIndexes.length > 0) {
          if (!backupCorruptItems(diskRaw, inspected)) return false;
          invalidDiskItems = inspected.invalidItems;
        } else {
          quarantinedCount = 0;
          quarantineCopyFailed = false;
        }
        for (const entry of inspected.entries) byId.set(entry.id, entry);
      }
      for (const entry of queue) byId.set(entry.id, mergePlay(byId.get(entry.id), entry));
      for (const entry of nextQueue) byId.set(entry.id, mergePlay(byId.get(entry.id), entry));
      for (const id of removeIds) byId.delete(id);
      const mergedQueue = [...byId.values()];
      storage.setItem(RANKING_PENDING_STORAGE_KEY, JSON.stringify([...mergedQueue, ...invalidDiskItems]));
      queue = mergedQueue;
      storageAvailable = true;
      quarantineCopyFailed = false;
      quarantinedCount = invalidDiskItems.length;
      payloadConflict = false;
      return true;
    } catch (error) {
      if (error instanceof PayloadConflictError) {
        payloadConflict = true;
        return false;
      }
      storageAvailable = false;
      return false;
    }
  }

  function persistCurrentQueue(): boolean {
    if (persist(queue)) return true;
    return false;
  }

  function addEntry(entry: StoredPlay): boolean {
    const nextQueue = [...queue, entry];
    queue = nextQueue;
    const saved = persistCurrentQueue();
    publish();
    return saved;
  }

  function replaceEntry(entry: StoredPlay): boolean {
    const index = queue.findIndex(item => item.id === entry.id);
    if (index < 0) return false;
    const nextQueue = [...queue];
    nextQueue[index] = entry;
    queue = nextQueue;
    return persistCurrentQueue();
  }

  function removeEntry(id: string): boolean {
    const nextQueue = queue.filter(entry => entry.id !== id);
    if (nextQueue.length === queue.length) return true;
    if (!persist(nextQueue, [id])) return false;
    publish();
    return true;
  }

  function findEntry(id: string): StoredPlay | undefined {
    return queue.find(entry => entry.id === id);
  }

  function makeFailure(
    operation: RankingOperation,
    context: Partial<Pick<RankingDiagnostic, 'gameSlug' | 'startId' | 'playId' | 'submissionId'>>,
    status: 'retryable_failed' | 'permanent_failed',
    phase: RankingFailurePhase,
    httpStatus: number | null = null,
    serverCode: string | null = null,
    ranked = true,
    localPlayUnrecorded = false,
  ): RankingPlayStatus {
    const diagnostic = makeDiagnostic(operation, context, now, httpStatus, serverCode);
    return { state: status, ranked, phase, localPlayUnrecorded, diagnostic };
  }

  async function rpc<T>(
    operation: RankingOperation,
    args: Record<string, unknown>,
    context: Partial<Pick<RankingDiagnostic, 'gameSlug' | 'startId' | 'playId' | 'submissionId'>>,
  ): Promise<RpcResult<T>> {
    if (!fetchImpl) {
      return {
        ok: false,
        status: 'retryable_failed',
        diagnostic: makeDiagnostic(operation, context, now, null, 'FETCH_UNAVAILABLE'),
      };
    }
    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(new Error('ranking request timed out'));
      }, timeoutMs);
    });
    try {
      const request = (async () => {
        const response = await fetchImpl.call(globalThis, `${supabaseUrl}/rest/v1/rpc/${operation}`, {
          method: 'POST',
          headers: {
            apikey: publishableKey,
            Authorization: `Bearer ${publishableKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(args),
          signal: controller.signal,
        });
        const retryAfterMs = operation === 'start_faitofuraito_guest_play_v1' && (response.status === 429 || response.status === 503)
          ? anonymousRetryDelay(response.headers?.get('Retry-After'),now().getTime()) : undefined;
        if (retryAfterMs !== undefined) {
          void response.body?.cancel().catch(() => {});
          return { response, body: null, invalidJson: false, retryAfterMs };
        }
        try {
          return { response, body: await response.json(), invalidJson: false };
        } catch {
          return { response, body: null, invalidJson: true };
        }
      })();
      const { response, body, invalidJson, retryAfterMs } = await Promise.race([request, timeout]);
      if (invalidJson) {
        const status = response.ok ? 'retryable_failed' : classifyHttpFailure(response.status, null, '');
        return {
          ok: false,
          status,
          diagnostic: makeDiagnostic(operation, context, now, response.status, 'INVALID_JSON'),
        };
      }
      if (!response.ok) {
        const errorBody = isRecord(body) ? body : {};
        const code = safeCode(errorBody.code);
        const message = typeof errorBody.message === 'string' ? errorBody.message.slice(0, 500) : '';
        return {
          ok: false,
          status: classifyHttpFailure(response.status, code, message),
          diagnostic: makeDiagnostic(operation, context, now, response.status, code),
          ...(retryAfterMs !== undefined ? {retryAfterMs} : {}),
        };
      }
      return { ok: true, data: body as T };
    } catch (error) {
      const timedOut = error instanceof Error && /timed out/i.test(error.message);
      return {
        ok: false,
        status: 'retryable_failed',
        diagnostic: makeDiagnostic(operation, context, now, null, timedOut ? 'TIMEOUT' : 'NETWORK_ERROR'),
      };
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  }

  function failureFromData(
    operation: RankingOperation,
    entry: StoredPlay,
    phase: RankingFailurePhase,
    reason: unknown,
  ): RankingPlayStatus {
    const retryable = isRetryableReason(reason);
    const status: 'retryable_failed' | 'permanent_failed' = retryable ? 'retryable_failed' : 'permanent_failed';
    const serverCode = safeCode(reason);
    return makeFailure(
      operation,
      { gameSlug: entry.gameSlug, startId: entry.startId, playId: entry.playId ?? undefined, submissionId: entry.result?.submissionId },
      status,
      phase,
      null,
      serverCode,
      entry.displayName !== null,
      phase === 'start' && !entry.playId,
    );
  }

  function protocolFailure(
    operation: RankingOperation,
    entry: StoredPlay,
    phase: RankingFailurePhase,
    serverCode: string,
  ): RankingPlayStatus {
    return makeFailure(
      operation,
      { gameSlug: entry.gameSlug, startId: entry.startId, playId: entry.playId ?? undefined, submissionId: entry.result?.submissionId },
      'retryable_failed',
      phase,
      null,
      serverCode,
      entry.displayName !== null,
      phase === 'start' && !entry.playId,
    );
  }

  const automaticGuestExpiry = options.autoRetryPending === true && typeof window !== 'undefined';
  let guestExpiryTimer: ReturnType<typeof setTimeout> | undefined;
  const awakenedGuestDeadlines = new Map<string,number>();

  type GuestRescue = {entry:StoredPlay; startedAt:number; due?:number; failures?:number; terminal?:boolean};
  const rescuedGuests=new Set<string>();
  let rescueDb:Promise<IDBDatabase|null>|undefined;
  let opensForCreation=false;
  let rescueTimer:ReturnType<typeof setTimeout>|undefined;
  let rescueFlush:Promise<void>|undefined;
  let rescueTimerKey: string|undefined;
  let rescueDebounce = false;

  function guestStorageFactory(): IDBFactory | undefined {
    try { return globalThis.indexedDB; }
    catch { return undefined; }
  }

  function openGuestRescue(create:boolean):Promise<IDBDatabase|null>{
    const factory=guestStorageFactory();
    if(!factory)return Promise.resolve(null);
    if(rescueDb)return create&&!opensForCreation?rescueDb.then(db=>db??openGuestRescue(true)):rescueDb;
    opensForCreation=create;
    rescueDb=new Promise<IDBDatabase|null>(resolve=>{
      try{
        const request=factory.open('faitofuraito:legacy-guest-rescue:v1');
        let blocked=false;
        request.onupgradeneeded=()=>{if(create)request.result.createObjectStore('starts');else request.transaction?.abort();};
        request.onblocked=()=>{blocked=true;resolve(null);};
        request.onerror=()=>resolve(null);
        request.onsuccess=()=>{
          const db=request.result;
          if(blocked||!db.objectStoreNames.contains('starts')){db.close();resolve(null);return;}
          db.onversionchange=()=>{db.close();rescueDb=undefined;};
          resolve(db);
        };
      }catch{resolve(null);}
    }).then(db=>{if(!db)rescueDb=undefined;return db;});
    return rescueDb;
  }

  async function rescueStore<T>(mode:IDBTransactionMode,create:boolean,work:(store:IDBObjectStore,done:(value:T)=>void)=>void):Promise<T|undefined>{
    const db=await openGuestRescue(create);
    if(!db)return undefined;
    return new Promise(resolve=>{
      try{
        const tx=db.transaction('starts',mode);
        let value:T|undefined;
        work(tx.objectStore('starts'),next=>{value=next;});
        tx.oncomplete=()=>resolve(value);
        tx.onabort=tx.onerror=()=>resolve(undefined);
      }catch{resolve(undefined);}
    });
  }

  function rescueRead(id?:string) {
    return rescueStore<GuestRescue[]>('readonly',false,(store,done)=>{
      const query=id?store.get(id):store.getAll();
      query.onsuccess=()=>done(id?(query.result?[query.result]:[]):query.result);
    });
  }

  function rescueSave(row:GuestRescue) {
    return rescueStore<boolean>('readwrite',true,(store,done)=>{
      const q=store.get(row.entry.id);
      q.onsuccess=()=>{
        if(q.result===undefined){store.add(row,row.entry.id);done(true);}
        else done(q.result?.entry?.startId===row.entry.startId&&q.result?.startedAt===row.startedAt);
      };
    });
  }

  function rescueUpdate(row:GuestRescue,remove=false) {
    return rescueStore<boolean>('readwrite',false,(store,done)=>{
      const q=store.get(row.entry.id);
      q.onsuccess=()=>{
        if(q.result?.startedAt!==row.startedAt || q.result?.entry?.startId!==row.entry.startId){done(false);return;}
        if(remove)store.delete(row.entry.id);
        else store.put({...row,due:Math.max(q.result.due??0,row.due??0)},row.entry.id);
        done(true);
      };
    });
  }

  function rescueWake(rows:GuestRescue[]) {
    if(!automaticGuestExpiry||globalThis.navigator?.onLine===false)return;
    const list=rows.filter(row=>!row.terminal&&(row.due??0)>now().getTime()).sort((a,b)=>a.due!-b.due!);
    const row=list[0];
    if(!row)return;
    const key=row.entry.id+':'+row.due;
    if(key===rescueTimerKey)return;
    rescueTimerKey=key;
    if(rescueTimer!==undefined)clearTimeout(rescueTimer);
    rescueTimer=setTimeout(()=>{rescueTimer=undefined;rescueTimerKey=undefined;void flushGuestRescues();},
      Math.max(0,row.due!-now().getTime()));
  }

  async function keepRescueFailure(row:GuestRescue, status:RankingPlayStatus, wait?:number) {
    if(status.state==='permanent_failed')await rescueUpdate({...row,terminal:true});
    else if(status.state==='retryable_failed'){
      const failures=Math.min(6,(row.failures??0)+1);
      const fallback=Math.min(900_000,30_000*2**(failures-1));
      await rescueUpdate({...row,failures,due:now().getTime()+Math.max(wait??0,fallback)});
    }
    setStatus(row.entry.id,status);
  }

  function flushGuestRescues():Promise<void> {
    if(rescueFlush)return rescueFlush;
    if(!guestStorageFactory()||globalThis.navigator?.onLine===false)return Promise.resolve();
    rescueDebounce=false;
    rescueFlush=(async()=>{
      const rows=await rescueRead()??[];
      for(const row of rows){
        const entry=row?.entry;
        if(!entry || row.terminal || entry.displayName!==null || !isUuid(entry.id) || entry.startId!==entry.id ||
           (entry.mode!=='normal'&&entry.mode!=='easy') || entry.gameSlug!==RANKING_MODES[entry.mode].slug ||
           typeof entry.clientVersion!=='string' || !Number.isSafeInteger(row.startedAt) ||
           (row.due??0)>now().getTime())continue;
        const work=async()=>{
          const [current]=await rescueRead(entry.id)??[];
          if(!current || current.terminal || (current.due??0)>now().getTime())return;
          rescuedGuests.add(entry.id);
          const operation='start_faitofuraito_guest_play_v1';
          const response=await rpc<unknown>(operation,{p_start_id:entry.startId,p_game_slug:entry.gameSlug,
            p_client_version:entry.clientVersion},{gameSlug:entry.gameSlug,startId:entry.startId});
          if(!response.ok){
            await keepRescueFailure(current,{state:response.status,ranked:false,phase:'start',localPlayUnrecorded:true,diagnostic:response.diagnostic},response.retryAfterMs);
            return;
          }
          if(isRecord(response.data) && response.data.accepted===false){
            await keepRescueFailure(current,failureFromData(operation,entry,'start',response.data.reason));
            return;
          }
          const receipt=validateStartResponse(entry,response.data);
          if(receipt){
            await rescueUpdate(current,true);
            setStatus(entry.id,{state:'unranked',ranked:false,phase:null,localPlayUnrecorded:false,
              reason:entry.guestReason??'anonymous',counted:true,playId:receipt.playId});
          }else await keepRescueFailure(current,protocolFailure(operation,entry,'start','INVALID_START_RESPONSE'));
        };
        const locks=globalThis.navigator?.locks;
        if(locks)await locks.request('faitofuraito:guest-rescue:'+entry.id,work);
        else await work();
      }
      rescueWake(await rescueRead()??[]);
    })().catch(()=>{}).finally(()=>{
      rescueFlush=undefined;
      if(rescueDebounce)void flushGuestRescues();
    });
    return rescueFlush;
  }

  function armGuestExpiry() {
    if (!automaticGuestExpiry) return;
    if (guestExpiryTimer !== undefined) clearTimeout(guestExpiryTimer);
    guestExpiryTimer = undefined;
    for (const id of awakenedGuestDeadlines.keys()) {
      if (!findEntry(id)) awakenedGuestDeadlines.delete(id);
    }
    if (globalThis.navigator?.onLine === false) return;
    const waiting = queue.filter(e => e.displayName === null && !e.playId &&
      e.lastFailure?.status === 'retryable_failed' && (e.guestRetryNotBefore ?? 0) > 0 &&
      awakenedGuestDeadlines.get(e.id) !== e.guestRetryNotBefore);
    if (!waiting.length) return;
    const earliest = Math.min(...waiting.map(e=>e.guestRetryNotBefore!));
    guestExpiryTimer = setTimeout(() => {
      guestExpiryTimer = undefined;
      if (globalThis.navigator?.onLine === false) return;
      void (async()=>{
        for (const entry of waiting) {
          const due = entry.guestRetryNotBefore!;
          if (due > now().getTime() || awakenedGuestDeadlines.get(entry.id) === due) continue;
          awakenedGuestDeadlines.set(entry.id,due);
          const recover = async()=>{
            // An earlier tab may have confirmed and removed the durable entry.
            // If it is absent, do not resurrect an accepted receipt just to retry.
            try {
              const disk = JSON.parse(storage?.getItem(RANKING_PENDING_STORAGE_KEY) ?? '[]');
              if (!Array.isArray(disk) || !disk.some(e=>isRecord(e) && e.id===entry.id)) return;
            } catch { return; }
            await enqueue(entry.id);
          };
          if (globalThis.navigator?.locks) {
            await navigator.locks.request('faitofuraito:guest-expiry:'+entry.id,{ifAvailable:true},lock=>lock ? recover() : undefined);
          } else await recover();
        }
      })().catch(()=>{}).finally(armGuestExpiry);
    },Math.min(3_600_000,Math.max(0,earliest-now().getTime())));
  }

  function keepFailure(entry: StoredPlay, status: RankingPlayStatus, guestRetryNotBefore?: number): RankingPlayStatus {
    if (status.state === 'retryable_failed' || status.state === 'permanent_failed') {
      const latest = findEntry(entry.id) ?? entry;
      const replacement: StoredPlay = {
        ...latest,
        ...(guestRetryNotBefore === undefined ? {} : {guestRetryNotBefore}),
        lastFailure: { phase: status.phase, status: status.state, diagnostic: status.diagnostic },
      };
      if (replaceEntry(replacement) && guestRetryNotBefore !== undefined) armGuestExpiry();
    }
    setStatus(entry.id, status);
    return status;
  }

  function validateStartResponse(entry: StoredPlay, raw: unknown): { playId: string } | null {
    if (!isRecord(raw) || raw.accepted !== true || raw.start_id !== entry.startId || raw.game_slug !== entry.gameSlug || !isUuid(raw.play_id)) return null;
    if (entry.displayName !== null) {
      return raw.display_name === entry.displayName && raw.normalized_name === entry.displayName && raw.client_version === entry.clientVersion
        ? { playId: raw.play_id }
        : null;
    }
    return true === (raw.duplicate === true || raw.duplicate === false) ? { playId: raw.play_id } : null;
  }

  function validateFinishResponse(entry: StoredPlay, raw: unknown): boolean {
    if (!isRecord(raw)) return false;
    return raw.accepted === true
      && raw.play_id === entry.playId
      && raw.game_slug === entry.gameSlug
      && raw.result_type === entry.result?.resultType
      && raw.reached_wave === 1
      && raw.score === entry.result?.score;
  }

  function validateSubmitResponse(entry: StoredPlay, raw: unknown): { isFirstPlay: boolean; isNewBest: boolean } | null {
    if (!Array.isArray(raw) || raw.length !== 1 || !isRecord(raw[0])) return null;
    const row = raw[0];
    const submittedScore = entry.result?.score;
    if (!isIntegerInRange(submittedScore, 0, RANKING_MAX_SCORE)) return null;
    if (row.accepted !== true || row.result_submission_id !== entry.result?.submissionId || row.result_play_id !== entry.playId) return null;
    const duplicateDisplayNameValid = row.was_duplicate === true
      && typeof row.result_display_name === 'string'
      && normalizePlayerName(row.result_display_name) === row.result_display_name;
    if (row.result_normalized_name !== entry.displayName
      || (row.result_display_name !== entry.displayName && !duplicateDisplayNameValid)
      || !isIntegerInRange(row.result_first_score, 0, RANKING_MAX_SCORE)) return null;
    if (!isIntegerInRange(row.result_best_score, 0, RANKING_MAX_SCORE)
      || row.result_best_score < submittedScore
      || row.result_best_score < row.result_first_score
      || !isIntegerInRange(row.result_play_count, 1, POSTGRES_INT4_MAX)) return null;
    if (typeof row.is_first_play !== 'boolean' || typeof row.is_new_best !== 'boolean' || typeof row.was_duplicate !== 'boolean') return null;
    return { isFirstPlay: row.is_first_play, isNewBest: row.is_new_best };
  }

  async function processEntry(entryId: string, includePermanent: boolean): Promise<RankingPlayStatus> {
    let entry = findEntry(entryId);
    if (!entry) return statuses.get(entryId) ?? { state: 'queued', ranked: false, phase: 'start', localPlayUnrecorded: true };
    const previousStatus = statuses.get(entry.id);
    if ((previousStatus?.state === 'submitted' || previousStatus?.state === 'unranked') && !findEntry(entry.id)) return previousStatus;
    if (previousStatus?.state === 'permanent_failed' && !includePermanent) return previousStatus;
    if (storageCorrupt || !storage) {
      const phase = entry.result ? 'finish' : 'start';
      const status: RankingPlayStatus = {
        state: 'local_unrecorded',
        ranked: entry.displayName !== null,
        phase,
        localPlayUnrecorded: true,
        reason: entry.guestReason === 'invalid_name' ? 'invalid_name' : 'storage_unavailable',
      };
      setStatus(entry.id, status);
      return status;
    }

    // Ensure the same identifiers and frozen payload are durable before any network write.
    if (!persistCurrentQueue()) {
      const status: RankingPlayStatus = {
        state: 'local_unrecorded',
        ranked: entry.displayName !== null,
        phase: entry.result ? 'finish' : 'start',
        localPlayUnrecorded: true,
        reason: entry.guestReason === 'invalid_name' ? 'invalid_name' : 'storage_unavailable',
      };
      setStatus(entry.id, status);
      return status;
    }

    // Re-read after merging storage so an already-open tab cannot ignore a wait saved by its sibling.
    entry = findEntry(entryId) ?? entry;
    if (entry.displayName === null && !entry.playId && (entry.guestRetryNotBefore ?? 0) > now().getTime()) {
      armGuestExpiry();
      return statusFor(entry);
    }

    if (!entry.playId) {
      setStatus(entry.id, { state: 'starting', ranked: entry.displayName !== null, phase: 'start', localPlayUnrecorded: false });
      const operation: RankingOperation = entry.displayName === null ? 'start_faitofuraito_guest_play_v1' : 'start_game_play_v1';
      const args = entry.displayName === null
        ? { p_start_id: entry.startId, p_game_slug: entry.gameSlug, p_client_version: entry.clientVersion }
        : { p_start_id: entry.startId, p_display_name: entry.displayName, p_game_slug: entry.gameSlug, p_client_version: entry.clientVersion };
      const response = await rpc<unknown>(operation, args, { gameSlug: entry.gameSlug, startId: entry.startId });
      if (!response.ok) return keepFailure(entry, {
        state: response.status,
        ranked: entry.displayName !== null,
        phase: 'start',
        localPlayUnrecorded: true,
        diagnostic: response.diagnostic,
      }, response.retryAfterMs === undefined ? undefined : now().getTime()+response.retryAfterMs);
      if (isRecord(response.data) && response.data.accepted === false) {
        return keepFailure(entry, failureFromData(operation, entry, 'start', response.data.reason));
      }
      const started = validateStartResponse(entry, response.data);
      if (!started) return keepFailure(entry, protocolFailure(operation, entry, 'start', 'INVALID_START_RESPONSE'));
      // The result may have been frozen while the start request was in flight.
      const latest = findEntry(entry.id) ?? entry;
      entry = { ...latest, playId: latest.playId ?? started.playId, lastFailure: null };
      if (!replaceEntry(entry)) {
        const status: RankingPlayStatus = {
          state: 'local_unrecorded',
          ranked: entry.displayName !== null,
          phase: 'start',
          localPlayUnrecorded: true,
          reason: entry.guestReason === 'invalid_name' ? 'invalid_name' : 'storage_unavailable',
        };
        setStatus(entry.id, status);
        return status;
      }
      if (entry.displayName === null) {
        const status: RankingPlayStatus = {
          state: 'unranked',
          ranked: false,
          phase: null,
          localPlayUnrecorded: false,
          reason: entry.guestReason ?? 'anonymous',
          counted: true,
          ...(entry.playId ? { playId: entry.playId } : {}),
        };
        removeEntry(entry.id);
        setStatus(entry.id, status);
        return status;
      }
    }

    entry = findEntry(entry.id) ?? entry;
    if (!entry.result && restoredIncomplete.has(entry.id)) {
      const status: RankingPlayStatus = {
        state: 'unranked',
        ranked: false,
        phase: null,
        localPlayUnrecorded: false,
        reason: 'retired',
        counted: Boolean(entry.playId),
        ...(entry.playId ? { playId: entry.playId } : {}),
      };
      if (entry.playId) removeEntry(entry.id);
      setStatus(entry.id, status);
      return status;
    }

    if (!entry.result) {
      const status: RankingPlayStatus = { state: 'started', ranked: entry.displayName !== null, phase: null, localPlayUnrecorded: false };
      setStatus(entry.id, status);
      return status;
    }

    if (!entry.playId) return keepFailure(entry, protocolFailure('finish_game_play_v1', entry, 'finish', 'MISSING_PLAY_ID'));

    if (!entry.finishConfirmed) {
      if (entry.displayName === null) {
        const status: RankingPlayStatus = {
          state: 'unranked', ranked: false, phase: null, localPlayUnrecorded: false,
          reason: 'retired', counted: true, playId: entry.playId ?? undefined,
        };
        removeEntry(entry.id);
        setStatus(entry.id, status);
        return status;
      }
      setStatus(entry.id, { state: 'starting', ranked: true, phase: 'finish', localPlayUnrecorded: false });
      const finishResponse = await rpc<unknown>('finish_game_play_v1', {
        p_play_id: entry.playId,
        p_display_name: entry.displayName,
        p_game_slug: entry.gameSlug,
        p_result_type: entry.result.resultType,
        p_reached_wave: 1,
        p_score: entry.result.score,
        p_client_version: entry.clientVersion,
        p_ranking_score: null,
      }, { gameSlug: entry.gameSlug, startId: entry.startId, playId: entry.playId, submissionId: entry.result.submissionId });
      if (!finishResponse.ok) return keepFailure(entry, {
        state: finishResponse.status,
        ranked: true,
        phase: 'finish',
        localPlayUnrecorded: false,
        diagnostic: finishResponse.diagnostic,
      });
      if (isRecord(finishResponse.data) && finishResponse.data.accepted === false) {
        return keepFailure(entry, failureFromData('finish_game_play_v1', entry, 'finish', finishResponse.data.reason));
      }
      if (!validateFinishResponse(entry, finishResponse.data)) return keepFailure(entry, protocolFailure('finish_game_play_v1', entry, 'finish', 'INVALID_FINISH_RESPONSE'));
      entry = { ...(findEntry(entry.id) ?? entry), finishConfirmed: true, lastFailure: null };
      if (!replaceEntry(entry)) {
        const status: RankingPlayStatus = {
          state: 'local_unrecorded', ranked: true, phase: 'finish', localPlayUnrecorded: true, reason: 'storage_unavailable',
        };
        setStatus(entry.id, status);
        return status;
      }
      if (entry.result?.resultType === 'retire') {
        const status: RankingPlayStatus = {
          state: 'unranked', ranked: false, phase: null, localPlayUnrecorded: false,
          reason: 'retired', counted: true, playId: entry.playId ?? undefined,
        };
        removeEntry(entry.id);
        setStatus(entry.id, status);
        return status;
      }
    }

    if (!entry.result || !entry.playId || !entry.displayName) {
      return keepFailure(entry, protocolFailure('submit_score_idempotent_v1', entry, 'submit', 'INCOMPLETE_FROZEN_RESULT'));
    }
    const frozenResult = entry.result;
    const playId = entry.playId;
    const displayName = entry.displayName;
    setStatus(entry.id, { state: 'starting', ranked: true, phase: 'submit', localPlayUnrecorded: false });
    const submitResponse = await rpc<unknown>('submit_score_idempotent_v1', {
      p_play_id: playId,
      p_submission_id: frozenResult.submissionId,
      p_display_name: displayName,
      p_game_slug: entry.gameSlug,
      p_score: frozenResult.score,
      p_client_version: entry.clientVersion,
    }, { gameSlug: entry.gameSlug, startId: entry.startId, playId, submissionId: frozenResult.submissionId });
    if (!submitResponse.ok) return keepFailure(entry, {
      state: submitResponse.status,
      ranked: true,
      phase: 'submit',
      localPlayUnrecorded: false,
      diagnostic: submitResponse.diagnostic,
    });
    if (Array.isArray(submitResponse.data) && submitResponse.data.length === 1 && isRecord(submitResponse.data[0]) && submitResponse.data[0].accepted === false) {
      return keepFailure(entry, failureFromData('submit_score_idempotent_v1', entry, 'submit', submitResponse.data[0].reason));
    }
    const submitted = validateSubmitResponse(entry, submitResponse.data);
    if (!submitted) return keepFailure(entry, protocolFailure('submit_score_idempotent_v1', entry, 'submit', 'INVALID_SUBMIT_RESPONSE'));
    const status: RankingPlayStatus = {
      state: 'submitted',
      ranked: true,
      phase: null,
      localPlayUnrecorded: false,
      playId,
      submissionId: frozenResult.submissionId,
      isFirstPlay: submitted.isFirstPlay,
      isNewBest: submitted.isNewBest,
    };
    removeEntry(entry.id);
    setStatus(entry.id, status);
    return status;
  }

  function enqueue(id: string, includePermanent = false): Promise<RankingPlayStatus> {
    const queuedStatus = (): RankingPlayStatus => {
      const entry = findEntry(id);
      return entry
        ? { state: 'queued', ranked: entry.displayName !== null, phase: entry.result ? (entry.finishConfirmed ? 'submit' : 'finish') : 'start', localPlayUnrecorded: true }
        : { state: 'queued', ranked: false, phase: 'start', localPlayUnrecorded: true };
    };
    const previous = processors.get(id) ?? Promise.resolve(statuses.get(id) ?? queuedStatus());
    const task = previous.catch(() => statuses.get(id) ?? queuedStatus())
      .then(() => processEntry(id, includePermanent))
      .catch(() => {
        const entry = findEntry(id);
        if (!entry) return statuses.get(id) ?? queuedStatus();
        const operation: RankingOperation = entry.result ? (entry.finishConfirmed ? 'submit_score_idempotent_v1' : 'finish_game_play_v1') : entry.displayName ? 'start_game_play_v1' : 'start_faitofuraito_guest_play_v1';
        const phase: RankingFailurePhase = entry.result ? (entry.finishConfirmed ? 'submit' : 'finish') : 'start';
        const status = makeFailure(operation, { gameSlug: entry.gameSlug, startId: entry.startId, playId: entry.playId ?? undefined, submissionId: entry.result?.submissionId }, 'retryable_failed', phase, null, 'CLIENT_ERROR', entry.displayName !== null, phase === 'start' && !entry.playId);
        return keepFailure(entry, status);
      });
    processors.set(id, task);
    void task.then(() => {
      if (processors.get(id) === task) processors.delete(id);
    }, () => {
      if (processors.get(id) === task) processors.delete(id);
    });
    return task;
  }

  function getPlayStatus(handle: RankingPlayHandle | string): RankingPlayStatus {
    const id = typeof handle === 'string' ? handle : handle.id;
    const entry = findEntry(id);
    if (entry) return statusFor(entry);
    return statuses.get(id) ?? {
      state: 'queued',
      ranked: typeof handle === 'string' ? false : handle.ranked,
      phase: 'start',
      localPlayUnrecorded: true,
    };
  }

  function getPendingStatus(): RankingPendingStatus {
    const entries = queue
      .filter(entry => {
        const status = statusFor(entry);
        return entry.result !== null || (status.state !== 'started' && status.state !== 'submitted' && status.state !== 'unranked');
      })
      .map(entry => ({ handle: makeHandle(entry), hasResult: entry.result !== null, status: statusFor(entry) }));
    const resultCount = entries.filter(entry => entry.hasResult).length;
    const startCount = entries.length - resultCount;
    const retryableCount = entries.filter(entry => isRetryableStatus(entry.status)).length;
    return {
      pendingCount: entries.length,
      resultCount,
      startCount,
      retryableCount,
      incompleteCount: entries.filter(entry => !entry.hasResult).length,
      hasPendingResults: resultCount > 0,
      hasPendingStarts: startCount > 0,
      storageAvailable,
      quarantinedCount,
      quarantineCopyFailed,
      payloadConflict,
      entries,
    };
  }

  function beginPlay(input: { mode: RankingMode; displayName?: string | null }): RankingPlayHandle {
    if (input.mode !== 'normal' && input.mode !== 'easy') throw new TypeError('Unknown ranking mode');
    const disposition = getNameDisposition(input.displayName);
    const id = nextUniqueId();
    const entry: StoredPlay = {
      schema: 1,
      id,
      startId: id,
      mode: input.mode,
      gameSlug: RANKING_MODES[input.mode].slug,
      clientVersion: RANKING_CLIENT_VERSION,
      displayName: disposition.displayName,
      guestReason: disposition.reason,
      playId: null,
      result: null,
      finishConfirmed: false,
      lastFailure: null,
    };
    const handle = makeHandle(entry);
    const candidate=options.stagedGuestStart;
    if (candidate && disposition.displayName === null && candidate.accepts(input.mode)) {
      // Never expose a staged record to a cached legacy queue reader, even
      // briefly. A save failure does not mint a second ID via the old route.
      stagedGuestIds.set(id,disposition.reason==='invalid_name'?'invalid_name':'anonymous');
      const startedAt=now().getTime();
      setStatus(id,{state:'queued',ranked:false,phase:'start',localPlayUnrecorded:true});
      const fail=()=>setStatus(id,{state:'local_unrecorded',ranked:false,phase:'start',
        localPlayUnrecorded:true,reason:disposition.reason==='invalid_name'?'invalid_name':'storage_unavailable'});
      try {
        // The adapter may synchronously journal before awaiting IndexedDB.
        void candidate.record({startId:id,gameSlug:entry.gameSlug,clientVersion:entry.clientVersion,startedAt})
          .then(saved=>{if(!saved)fail()}).catch(fail);
      } catch { fail(); }
      return handle;
    }
    if (!addEntry(entry)) {
      if(disposition.displayName===null && guestStorageFactory()){
        rescuedGuests.add(id);
        const startedAt=now().getTime();
        setStatus(id,{state:'queued',ranked:false,phase:'start',localPlayUnrecorded:true});
        void rescueSave({entry,startedAt}).then(saved=>{
          if(saved){
            // A different save may land while a sender holds an older snapshot.
            rescueDebounce=true;
            void flushGuestRescues();
          }
          else setStatus(id,{state:'local_unrecorded',ranked:false,phase:'start',localPlayUnrecorded:true,reason:'storage_unavailable'});
        });
        return handle;
      }
      setStatus(id, {
        state: 'local_unrecorded',
        ranked: handle.ranked,
        phase: 'start',
        localPlayUnrecorded: true,
        reason: disposition.reason === 'invalid_name' ? 'invalid_name' : 'storage_unavailable',
      });
      return handle;
    }
    setStatus(id, { state: 'starting', ranked: handle.ranked, phase: 'start', localPlayUnrecorded: false });
    void enqueue(id);
    return handle;
  }

  async function finishPlay(handle: RankingPlayHandle, input: RankingFinishInput): Promise<RankingPlayStatus> {
    if (!handle || !isUuid(handle.id) || handle.startId !== handle.id) {
      return makeFailure('finish_game_play_v1', {}, 'permanent_failed', 'finish', null, 'INVALID_PLAY_HANDLE', false, true);
    }
    if (input.resultType !== 'game_over' && input.resultType !== 'retire') {
      const invalid = makeFailure('finish_game_play_v1', { startId: handle.startId }, 'permanent_failed', 'finish', null, 'INVALID_RESULT_TYPE', handle.ranked, true);
      setStatus(handle.id, invalid);
      return invalid;
    }
    if (!isIntegerInRange(input.score, 0, RANKING_MAX_SCORE)) {
      const invalid = makeFailure('finish_game_play_v1', { gameSlug: RANKING_MODES[handle.mode]?.slug, startId: handle.startId }, 'permanent_failed', 'finish', null, 'INVALID_SCORE', handle.ranked, true);
      setStatus(handle.id, invalid);
      return invalid;
    }
    const status = statuses.get(handle.id);
    if(rescuedGuests.has(handle.id)){
      await flushGuestRescues();
      return statuses.get(handle.id)??{state:'queued',ranked:false,phase:'start',localPlayUnrecorded:true};
    }
    const stagedReason=stagedGuestIds.get(handle.id);
    if(stagedReason&&options.stagedGuestStart){
      // Guest results must not trigger an old start or a ranked submission.
      const counted=await options.stagedGuestStart.isCounted(handle.id).catch(()=>false);
      if(counted){
        const settled:RankingPlayStatus={state:'unranked',ranked:false,phase:null,localPlayUnrecorded:false,reason:stagedReason,counted:true};
        setStatus(handle.id,settled);
        return settled;
      }
      return status??{state:'queued',ranked:false,phase:'start',localPlayUnrecorded:true};
    }
    if (status?.state === 'submitted' || status?.state === 'unranked') return status;
    const oldEntry = findEntry(handle.id);
    if (!oldEntry) return status ?? makeFailure('finish_game_play_v1', { startId: handle.startId }, 'permanent_failed', 'finish', null, 'MISSING_PLAY_SESSION', handle.ranked, true);
    // Guests are counted at start only. Keeping a result for one would misrepresent it as ranked work.
    if (oldEntry.displayName === null) return enqueue(oldEntry.id);
    if (oldEntry.result) {
      const sameResult = oldEntry.result.resultType === input.resultType && oldEntry.result.score === input.score;
      if (!sameResult) return makeFailure('finish_game_play_v1', { gameSlug: oldEntry.gameSlug, startId: oldEntry.startId, playId: oldEntry.playId ?? undefined, submissionId: oldEntry.result.submissionId }, 'permanent_failed', 'finish', null, 'FROZEN_RESULT_CONFLICT', oldEntry.displayName !== null, false);
      return enqueue(oldEntry.id);
    }
    const submissionId = nextUniqueId();
    const entry: StoredPlay = {
      ...oldEntry,
      result: { resultType: input.resultType, score: input.score, reachedWave: 1, submissionId },
      finishConfirmed: false,
      lastFailure: null,
    };
    if (!replaceEntry(entry)) {
      const localStatus: RankingPlayStatus = {
        state: 'local_unrecorded',
        ranked: entry.displayName !== null,
        phase: 'finish',
        localPlayUnrecorded: true,
        reason: entry.guestReason === 'invalid_name' ? 'invalid_name' : 'storage_unavailable',
      };
      setStatus(entry.id, localStatus);
      return localStatus;
    }
    setStatus(entry.id, { state: 'starting', ranked: entry.displayName !== null, phase: 'start', localPlayUnrecorded: false });
    return enqueue(entry.id);
  }

  async function retryPending(retryOptions: { includePermanent?: boolean } = {}): Promise<RankingPendingStatus> {
    await flushGuestRescues();
    const includePermanent = retryOptions.includePermanent ?? false;
    const ids = queue
      .filter(entry => {
        const status = statusFor(entry);
        return status.state !== 'started' && status.state !== 'submitted' && status.state !== 'unranked'
          && (includePermanent || status.state !== 'permanent_failed');
      })
      .map(entry => entry.id);
    for (const id of ids) await enqueue(id, includePermanent);
    return getPendingStatus();
  }

  function subscribe(listener: (snapshot: RankingServiceSnapshot) => void): () => void {
    listeners.add(listener);
    try { listener({ pending: getPendingStatus() }); } catch { /* Isolate UI listeners. */ }
    return () => listeners.delete(listener);
  }

  async function fetchBestRanking(mode: RankingMode, limit = 30): Promise<RankingFetchResult> {
    if (mode !== 'normal' && mode !== 'easy') {
      return {
        state: 'permanent_failed',
        rows: [],
        diagnostic: makeDiagnostic('get_best_score_ranking', {}, now, null, 'INVALID_MODE'),
      };
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return {
        state: 'permanent_failed',
        rows: [],
        diagnostic: makeDiagnostic('get_best_score_ranking', { gameSlug: RANKING_MODES[mode].slug }, now, null, 'INVALID_LIMIT'),
      };
    }
    const gameSlug = RANKING_MODES[mode].slug;
    const response = await rpc<unknown>('get_best_score_ranking', { p_game_slug: gameSlug, p_limit: limit }, { gameSlug });
    if (!response.ok) return { state: response.status, rows: [], diagnostic: response.diagnostic };
    if (!Array.isArray(response.data) || response.data.length > limit) {
      return {
        state: 'retryable_failed',
        rows: [],
        diagnostic: makeDiagnostic('get_best_score_ranking', { gameSlug }, now, null, 'INVALID_RANKING_BODY'),
      };
    }
    const rows: RankingRow[] = [];
    for (const value of response.data) {
      if (!isRecord(value)
        || !isIntegerInRange(value.rank_no, 1, Number.MAX_SAFE_INTEGER)
        || typeof value.display_name !== 'string'
        || !normalizePlayerName(value.display_name)
        || value.display_name.trim() !== value.display_name
        || !isIntegerInRange(value.first_score, 0, RANKING_MAX_SCORE)
        || !isIntegerInRange(value.best_score, 0, RANKING_MAX_SCORE)
        || !isIntegerInRange(value.play_count, 1, Number.MAX_SAFE_INTEGER)
        || (value.updated_at !== null && typeof value.updated_at !== 'string')) {
        return {
          state: 'retryable_failed',
          rows: [],
          diagnostic: makeDiagnostic('get_best_score_ranking', { gameSlug }, now, null, 'INVALID_RANKING_ROW'),
        };
      }
      rows.push({
        rank_no: value.rank_no,
        display_name: value.display_name,
        first_score: value.first_score,
        best_score: value.best_score,
        play_count: value.play_count,
        updated_at: value.updated_at,
      });
    }
    return { state: 'ready', rows, fetchedAt: now().toISOString() };
  }

  const service: RankingService = {
    beginPlay,
    finishPlay,
    retryPending,
    getPlayStatus,
    getPendingStatus,
    subscribe,
    fetchBestRanking,
  };

  if (automaticGuestExpiry) window.addEventListener('online',()=>{armGuestExpiry();void flushGuestRescues();});
  if ((options.autoRetryPending ?? false) && (queue.length > 0 || automaticGuestExpiry && guestStorageFactory())) {
    queueMicrotask(() => { void retryPending(); });
  }
  return service;
}

/** Browser singleton; its constructor schedules safe, idempotent recovery of persisted pending work. */
export const rankingService = createRankingService({ autoRetryPending: true });
