---
name: Android auth navigation
description: Recurrent blank screens after successful authentication; why modal dismiss experiments must not be treated as proven fixes.
---

Do not assume that persisting a valid session proves the sign-in transition works.
The user repeatedly reported a blank Android screen (sometimes a crash) immediately
after successful login, while restarting the app revealed the authenticated profile.

**Why:** earlier attempts using modal dismissal, delays, replacement of the tabs
navigator, and a generic effect watching the authenticated user did not reliably
resolve the issue on the user's Android device. Previously documented “correct”
modal patterns were hypotheses, not confirmed native fixes.

**How to apply:** avoid combining native modal teardown with rebuilding the tabs
navigator. Auth navigation must belong to the active operation, run only once after
the committed authenticated state, and not react to login/OTP updates originating
from an overlaid screen. Keep a home-stack fallback for direct links. The current
approach avoids native auth modals on Android; its native-device outcome remains
unconfirmed. Browser tests can check routing logic, not Android native transitions
or process crashes. Obtain native crash evidence before claiming a crash resolved.
