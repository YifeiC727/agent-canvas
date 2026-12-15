export type ApplicationErrorCode =
  | 'invalid_command'
  | 'invalid_policy'
  | 'not_found'
  | 'conflict'
  | 'permission_denied'
  | 'invalid_transition'
  | 'session_busy'
  | 'project_busy';

export class ApplicationError extends Error {
  constructor(readonly code: ApplicationErrorCode, message: string) {
    super(message);
    this.name = 'ApplicationError';
  }
}

export function invariant(condition: unknown, code: ApplicationErrorCode, message: string): asserts condition {
  if (!condition) throw new ApplicationError(code, message);
}
