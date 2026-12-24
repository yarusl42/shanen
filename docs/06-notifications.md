# Stage 06 — Local spaced-review reminders

**Prerequisite:** Stage 04 scheduler and mode registry; stage 05 recommended.
**Outcome:** Reminders at scheduled review times, without a server or push notification service.

## Work

- Integrate expo-notifications for local Android notifications. Request Android notification permission contextually; show disabled/system-blocked state and a way to open settings. Create notification channel. No remote push registration.
- Settings: separate notification toggle for every registered training mode; disabling a toggle never suspends, advances or resets that mode's schedule. Newly introduced modes inherit an explicit safe default (off until selected, unless user chooses enable-all). Provide quiet hours and reminder timing preferences; user can adjust.
- Next-due computation over existing scheduled reviewState entries only; new/unreviewed words have no autonomous due notification. Group due words/dictionaries by a configurable time bucket (suggest one hour) to avoid one notification per word. Display counts and mode labels, no private vocabulary text on lock screen by default.
- Reconcile scheduled local notifications on app launch/resume, after training finalization, dictionary/word deletion, changes to ladder/toggles, and relevant import/restore. Maintain stable notification IDs to cancel obsolete reminders; schedule a bounded rolling horizon and/or next due batch rather than unlimited notifications.
- On tap, open Training setup filtered/preselected to dictionaries and mode(s) represented; because only one mode can train at a time, use mode selection if several are due.
- Quiet hours delay notices, not review timestamps. Overdue counts remain accurate. Skips remain due, but avoid immediate notification storms; next grouped reminder only. Device reboot/timezone/battery restrictions must be tested/reconciled where feasible.

## Acceptance tests

- With a short test interval, real device receives local reminder while app backgrounded; tapping navigates to appropriate setup.
- Turn off one mode: its notices disappear while its due state and manual training remain intact.
- Complete a scheduled review: obsolete notification canceled/replaced; deleted dictionary not referenced.
- Permission denied/offline: app and training still functional. No network dependency.
- Verify Android timing limitations; exact off-device delivery cannot be guaranteed under OS battery policies. Report what was tested.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
