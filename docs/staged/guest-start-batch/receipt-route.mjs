// Integration contract only. The actual game's queue and finish RPC remain unchanged.
const slugs = new Set(['faitofuraito_normal', 'faitofuraito_easy'])
export function newStartRoute({ enabled = false, previous, mode }) {
  if (!slugs.has(mode)) throw new RangeError('Fight Flight mode not in scope')
  if (previous !== undefined) return previous === 'batch' ? 'batch' : 'legacy'
  return enabled ? 'batch' : 'legacy'
}
export function requestBody(entries) {
  if (!entries.length || entries.length > 12 || entries.some(e => e.transport !== 'batch' || !slugs.has(e.gameSlug) || e.playId))
    throw new RangeError('Only unacknowledged, batch-owned Fight Flight starts are eligible')
  return { p_receipts: entries.map(e => ({
    start_id:e.startId,
    game_slug:e.gameSlug,
    client_version:e.clientVersion,
    display_name:e.displayName,
    play_day:e.playDay,
  })) }
}
export function resolveStart(entry, status) {
  if (!status) return { disposition:'retain', entry }
  if (status.status === 'rejected') return { disposition:'quarantine', entry }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  if (status.status !== 'accepted' || status.accepted !== true || status.start_id !== entry.startId ||
      status.game_slug !== entry.gameSlug || !uuid.test(status.play_id ?? '') ||
      (entry.displayName !== null && (status.display_name !== entry.displayName ||
        status.normalized_name !== entry.displayName || status.client_version !== entry.clientVersion)) ||
      (entry.displayName === null && typeof status.duplicate !== 'boolean')) return { disposition:'retain', entry }
  return { disposition: entry.displayName === null ? 'guest-count-confirmed' : 'named-start-confirmed',
    entry: { ...entry, playId: status.play_id } }
}
