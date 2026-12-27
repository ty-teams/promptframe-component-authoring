export class PromptFrameCliError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly exitCode = 1,
    public readonly repairHint?: string,
    /** What the platform said to do after a refused request. */
    public readonly platform?: { nextAction?: string; retryable?: boolean },
  ) {
    super(message);
  }
}
