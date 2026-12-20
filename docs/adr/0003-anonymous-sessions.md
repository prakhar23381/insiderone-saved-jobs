# 0003. Anonymous users with a signed cookie

- Status: accepted
- Date: 2026-12-20

## Context
The job board has no login, but saved lists must not be shared between visitors.

## Decision
On first visit, issue a random user id in an `HttpOnly`, `SameSite=Lax` cookie signed with HMAC-SHA256 (`SESSION_SECRET`). Writes also need a double-submit CSRF token. Undo tokens are signed the same way, with a purpose and an expiry, so the server keeps no undo state.

## Consequences
- No accounts, passwords or personal data to protect.
- Clearing cookies loses the list. A real login could later map a user to the same stream id.
- Rotating `SESSION_SECRET` logs everyone out of their list.
