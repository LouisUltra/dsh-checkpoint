/**
 * Structured error taxonomy for the Checkpoint capability seam.
 * @module @louisultra/dsh-checkpoint/core
 */

export type CheckpointErrorCode =
  | 'CHECKPOINT_IO'
  | 'CHECKPOINT_WORKSPACE_ESCAPE'
  | 'CHECKPOINT_CURRICULUM_INVALID'
  | 'CHECKPOINT_STORE_INVALID'
  | 'CHECKPOINT_ITEM_INVALID'
  | 'CHECKPOINT_ATTEMPT_INVALID'
  | 'CHECKPOINT_SHEET_INVALID'

export class CheckpointError extends Error {
  readonly code: CheckpointErrorCode

  constructor(message: string, code: CheckpointErrorCode, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'CheckpointError'
    this.code = code
  }
}

export function isCheckpointError(error: unknown): error is CheckpointError {
  return error instanceof CheckpointError || (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'CheckpointError' &&
    typeof (error as { code?: unknown }).code === 'string'
  )
}

export function isErrnoCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code
}
