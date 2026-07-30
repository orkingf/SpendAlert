import type { ApiRequest, ViewerPrincipal } from "./types";
import type { ViewerAuthenticator } from "./api";

export class CloudBaseViewerAuthenticator implements ViewerAuthenticator {
  private readonly allowedUids: Set<string>;
  private readonly allowedEmails: Set<string>;

  constructor(
    private readonly auth: any,
    private readonly db: any,
    allowedUids: string,
    allowedEmails: string,
  ) {
    this.allowedUids = new Set(
      allowedUids
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    );
    this.allowedEmails = new Set(
      allowedEmails
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    );
  }

  async authenticate(request: ApiRequest): Promise<ViewerPrincipal | null> {
    if (!request.headers.authorization?.startsWith("Bearer ")) {
      return null;
    }
    const current = this.auth.getUserInfo();
    const uid = current?.uid as string | undefined;
    if (!uid) return null;
    const memberResult = await this.db.collection("members").doc(uid).get();
    const member = memberResult?.data?.[0] as
      | { uid?: string; email?: string; active?: boolean }
      | undefined;
    if (!member || member.active !== true || member.uid !== uid) return null;

    let email: string | undefined;
    try {
      if (this.allowedEmails.size > 0 || member.email) {
        const result = await this.auth.getEndUserInfo(uid);
        email = result?.userInfo?.email as string | undefined;
      }
    } catch {
      return null;
    }
    const allowlisted =
      this.allowedUids.has(uid) ||
      Boolean(email && this.allowedEmails.has(email.toLowerCase()));
    if (!allowlisted) return null;

    if (
      member.email &&
      (!email || member.email.toLowerCase() !== email.toLowerCase())
    ) {
      return null;
    }
    return email ? { uid, email } : { uid };
  }
}
