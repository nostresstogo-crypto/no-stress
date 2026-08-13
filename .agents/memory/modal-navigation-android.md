---
name: modal-navigation-android
description: How to navigate away from the auth modal on Android new arch (Fabric/JSI) without blank screens — patterns that failed and the correct solutions.
---

## The problem

On Android with `newArchEnabled: true` (Fabric/JSI), navigating away from a modal (`presentation: "modal"`) to a new screen is unreliable. Various approaches produce a blank dark screen (`#0E1120`).

## Patterns that FAILED

| Approach | Why it fails |
|---|---|
| `router.dismiss()` + `router.replace("/(tabs)")` with setTimeout(500ms) | `replace` remounts the (tabs) navigator that was already underneath → blank screen |
| `router.dismissTo(target)` | `dismissTo` is a POP — it can only reach screens already in the stack. `verify-email`, `partner-pending` are never in the stack → navigation fails silently |
| `router.dismiss()` + `router.replace()` immediately after `await setUser()` | React has not yet committed the state update → (tabs) briefly renders with stale auth state → blank screen |
| `(router as any).dismissAll?.()` right after `await setUser()` | Same race condition — state not yet committed |

## Correct patterns

### Login → (tabs): useEffect auto-dismiss in auth.tsx

`await setUser()` and `await setSession()` wait for AsyncStorage but NOT for React to commit state. Calling `router.dismiss()` immediately after races with the commit.

**Fix:** watch `user` from AppContext in a `useEffect`. React fires effects only after committing — so (tabs) already has the correct auth state when the modal dismisses.

```typescript
// In auth.tsx component body
const userOnMount = useRef(user);
useEffect(() => {
  if (user && !userOnMount.current) {
    router.dismiss();  // fires after React commits setUser() state
  }
}, [user]);

// In handleLogin — remove any direct navigation call after setUser/setSession
```

**Why:** `userOnMount` ref prevents auto-dismiss if the user was already logged in when the screen mounted.

### Registration → verify-email / partner-pending: push from within the modal

`verify-email` and `partner-pending` are NOT in the navigation stack when `auth` is open. Cannot use `dismissTo` (POP only) or `dismiss + navigate` (timing race).

**Fix:** call `router.push(target)` from within the open modal. The new card screen appears above the modal in the root stack. No dismiss needed, no timing dependency.

Stack after: `[(tabs) → auth (modal) → verify-email (card)]`

`verify-email` and `partner-pending` both have `gestureEnabled: false`, so users cannot swipe back to auth.

### Exiting verify-email / partner-pending back to (tabs): dismissAllAndGoHome()

```typescript
export function dismissAllAndGoHome() {
  (router as any).dismissAll?.();
}
```

`dismissAll()` pops everything to the first screen in the root stack (`(tabs)`), removing both `verify-email`/`partner-pending` AND the `auth` modal underneath. Stack result: `[(tabs)]`.

**Why:** plain `router.replace("/(tabs)")` from within these screens would leave `auth` sandwiched in the stack, which could appear if the user presses Android hardware back.

## navigation.ts function mapping

| Function | When to use |
|---|---|
| `dismissAndReplace(href)` | From a modal, navigate to a new route. For `/(tabs)`: fallback `router.dismiss()`. For other routes: `router.push()` (no dismiss). |
| `dismissAllAndGoHome()` | From verify-email or partner-pending, go cleanly back to (tabs). |
| `dismissAndPush(href)` | Available but currently unused; dismiss + setTimeout + push. |

## Key constraint

`router.dismissAll` is accessed via `(router as any).dismissAll?.()` because the TypeScript types may not expose it. The optional chaining means silent no-op if undefined — test after any expo-router version bump.
