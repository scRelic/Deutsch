import type { Word } from './data'
import type { DailyActivity, Rating, Review } from './spacedRepetition'
import type { TrainingResult } from './training'
import type { LearningGoals } from './learningGoals'

export type PortableWord = Omit<Word, 'id' | 'key' | 'syncId'>
export type ReviewEvent = { wordId: string; at: number; rating: Rating } | {
  wordId: string; at: number; baseline: Omit<Review, 'id'>
}

export type Change =
  | { kind: 'word'; id: string; value: PortableWord | null; initial?: boolean }
  | { kind: 'review'; id: string; value: ReviewEvent }
  | { kind: 'schedule'; id: string; value: { nextAt: number } }
  | { kind: 'training'; id: string; value: TrainingResult }
  | { kind: 'limit'; id: 'newLimit'; value: { value: number } }
  | { kind: 'goals'; id: 'daily'; value: LearningGoals }
  | { kind: 'learningTime'; id: string; value: { start: number; end: number } }
  | { kind: 'pack'; id: 'A1' | 'A2' | 'B1'; value: Record<string, never> }
  | { kind: 'activity'; id: string; value: DailyActivity }

export type Operation = Change & { opId: string; key: string; baseVersion: number; parent?: string; seq?: number }
export type ServerRecord = Change & { key: string; version: number }
export type Receipt = { opId: string; outcome: 'applied' | 'unchanged' | 'conflict'; record: ServerRecord }
export interface SyncState { id: 'state'; cursor: number; lastSuccess?: number; guestDecision?: 'imported' | 'skipped' }
export const initialSyncState: SyncState = { id: 'state', cursor: 0 }

export function operationId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const recordKey = ({ kind, id }: Change) => `${kind}:${id}`
