export type RenameErrorReason =
  | 'invalid-path'
  | 'same-path'
  | 'destination-exists'
  | 'destination-excluded'
  | 'stale-note'
  | 'not-utf8'
  | 'unaddressable'
  | 'unrepresentable'
  | 'meaning-changed'
  | 'write-failed'
  | 'rollback-failed';

export class RenameError extends Error {
  readonly reason: RenameErrorReason;
  readonly details: readonly string[];

  constructor(reason: RenameErrorReason, details: readonly string[], options?: ErrorOptions) {
    super(
      `Cannot rename: ${reason}${details.length > 0 ? ` (${details.join('; ')})` : ''}`,
      options,
    );
    this.name = 'RenameError';
    this.reason = reason;
    this.details = details;
  }
}
