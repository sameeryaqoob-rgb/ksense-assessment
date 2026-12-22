export class MalformedResponseError extends Error {
  override readonly name = 'MalformedResponseError';
}

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    message: string,
    readonly details: {
      readonly status?: number;
      readonly attempts: number;
      readonly body?: string;
      readonly cause?: unknown;
    },
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
  }
}
