# Changelog for kiro-qa-testing

All notable changes are recorded here. Versions follow semantic versioning.

## v1.1.0 (2026-12-15)
- POS tests now follow the kiro-pos version being tested: `POS_V2` (in tests/helpers.ts) is true when the kiro-pos
  checkout is v2.x. v1.x tests are unchanged; v2.x tests cover the same promises on the new screens: setup, GST split and
  round-off, one payment on rapid clicks, one item per tap, data kept after a reload (sign in again), UPI reference
  required and "confirmed by cashier, not verified", Close day "UPI to check with your bank".
- `setupPos` creates the v2 owner account (name and PIN 2580); new `signInPos` for after a reload.
- Motion test: v2 path (About KIRO toast in Settings → Help, a sheet usable while it animates in).
- Marked fixme for v2: links to the website and KIRO LUX shop (not in kiro-pos v2.0.0, owner to decide).

## v1.0.0 (2026-11-05)
- Created from `kirotick/KIRO_POS` (commit `252de09`) with the full history of the files it owns.
- Added README, CONTRIBUTING, SECURITY, CODEOWNERS, pull request template, Dependabot and CI with pinned actions.
