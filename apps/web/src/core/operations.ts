/** Errors shared by direct callers and thin HTTP adapters. */
export class OperationError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code = 'invalid_operation',
  ) {
    super(message);
  }
}
