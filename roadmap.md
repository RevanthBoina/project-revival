# Remaining migration steps

- [ ] Sign in with a real account in the app and confirm chats appear on a second device; sync was tested with a temporary test user against the backend only.
- [ ] Sign in with Apple: App Store review expects it beside Google sign-in; needs your own Apple developer credentials turned on first.
- [ ] Public privacy-policy page and account-deletion web address, required by the stores before submission.
- [ ] Import prior chats only if needed: the archive had no records, and the original app has no in-app export screen; sanitized CSV/JSON for `conversations` and `messages` is still needed.
- [ ] Reconnect and verify the user’s real chat endpoint in Profile; tests used a local stub, not a live provider.
- [ ] Verify native SecureStore read/write in an installed iOS/Android build; simulator screens were checked, but no provider key was saved.
- [ ] Decide whether to turn the source’s unused task-queue repository into a user-facing feature; no source screen or worker calls it.