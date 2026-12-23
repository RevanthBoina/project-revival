# Remaining migration steps

- [ ] Confirm device-only storage or cross-device sync; the app currently matches the source’s device-only behavior.
- [ ] Import prior chats only if needed: the archive had no records, and the original app has no in-app export screen; sanitized CSV/JSON for `conversations` and `messages` is still needed.
- [ ] Reconnect and verify the user’s real chat endpoint in Profile; tests used a local stub, not a live provider.
- [ ] Verify native SecureStore read/write in an installed iOS/Android build; simulator screens were checked, but no provider key was saved.
- [ ] Decide whether to turn the source’s unused task-queue repository into a user-facing feature; no source screen or worker calls it.