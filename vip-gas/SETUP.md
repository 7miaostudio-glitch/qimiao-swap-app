# VIP synchronization — staging checklist

**Do not merge or deploy this branch until all checks pass.** Live app and original private Firestore document remain unchanged. The initial GitHub branch deliberately contains a non-working admin UID placeholder, so no one can activate public publishing accidentally.

## Design
- Existing private source of truth: `users/{uid}/appData/snapshot_v2` and `snapshot_v2_part_*` (checksummed chunked stocks, trades, orders, folders); legacy `main` is only a migration fallback.
- Public event document: `publicEvents/bigbang-kl` contains only item ID, name, available stock, update timestamp. No contacts, photos, notes, or raw orders.
- Each VIP request is an isolated document under the event's requests collection; VIP only reads their own requests. Google login identifies each VIP across devices.
- Only Amanda's Firebase UID can publish stock or approve requests. Approval validates remaining stock in a transaction, records one existing-format trade, refreshes public inventory and updates request status. Pending requests do not reserve stock.
- Existing private save is not blocked by failure of subsequent public sync. The dashboard shows errors. Use the publish button to retry.
- Once enabled, subsequent saves refresh catalogue and linked request status. Deleted linked trade records are not automatically cancelled; use 已取消 instead of deleting. Other devices must reload before the first sync after activation. V2 revision checks reject stale writes; devices must reconnect and resolve conflicting local edits. VIP approval atomically writes chunks, the public catalogue, and the request. Ordinary private writes run first; catalogue failures are shown separately. No production tests have been run for these changes.

## Manual Firebase setup (no connector required)
1. Keep the JSON backup offline and verify restore using a separate test account/database or emulator; never restore onto production just to test.
2. In the existing project qimiaoswap, identify the admin Google user's UID under Authentication > Users. Do not share passwords or service account keys.
3. Create a **test environment** with synthetic inventory and separate test Firebase project before applying production rules. Substitute its test admin UID in the proposed firestore.rules. Verify the rules preserve private data security. Only after testing, substitute the real admin UID, review the exact rules, and deploy to existing project. Never loosen the existing users/{userId}/appData rule. Keep a copy of original deployed rules.
4. Google sign-in is already used by the existing app. For the Apps Script portal, verify authorized domains for its actual deployed origin (Google Apps Script HTML Service can use a googleusercontent iframe origin); if popup/redirect is not supported, use a first-party GitHub Pages VIP portal and return to Apps Script only once login is proven. Do not enable wildcard database access.
5. In a new Google Apps Script project paste vip-gas/Code.gs and vip-gas/Index.html (HTML file called Index). Deploy as web app, initially restrict access to test users where possible; do not publicly share until tests pass.

## Test before live deployment
- Private admin source remains accessible only to its owner.
- Test VIP A cannot read/write VIP B's request, cannot set Confirmed, cannot write catalogue or read admin private document.
- Admin enables catalogue and compare stock exactly with existing stats including reservations and cancelled trades/sales.
- VIP submits a photo link and stock request. No personal information enters catalogue.
- Admin approves one request, confirms one trade created, stock decremented, public VIP receives Confirmed. Repeat approval does not create duplicate; low stock rejects.
- Admin cancellation restores stock and shows Cancelled; mark completed shows Collected without double deducting.
- Verify Google login on real Apps Script deployed URL, including Safari and Chrome.
- Review security rules using emulator/test Firebase project. Only merge to main and apply production rules after tests, owner approval and backup.
- Current V2 integration has a JavaScript syntax check; prior pure stock-calculation tests passed. Emulator and live end-to-end tests are outstanding. Do not merge until the current main branch has been reconciled and tested.
