/** The data source needs the user to sign in (no session, or the session was rejected). */
export class AuthRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthRequiredError";
  }
}
