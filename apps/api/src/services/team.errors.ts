// Typed errors so the controller can map each case to the right HTTP status
// without inspecting message text.

export class ForbiddenError extends Error {}
export class NotFoundError extends Error {}
export class ConflictError extends Error {}
export class EmailNotVerifiedError extends Error {
  constructor() {
    super('Verify your email address before using invitations');
  }
}
