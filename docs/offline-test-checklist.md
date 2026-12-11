# Offline test checklist (real devices)

The Playwright `offline` project (`npm run e2e`, see ARCHITECTURE.md) proves the logic against the
production image in desktop Chromium. It cannot prove what a phone's operating system does to a PWA:
storage eviction, background suspension, the install flow, flaky radios. Run this list on real
devices **before each release** and paste the filled-in table into the release PR.

Use a release build served over HTTPS (a staging deploy or the Docker image behind a tunnel). Use a
test account with at least one group of three participants and a few expenses.

## Matrix

| Device and browser    | Mode                    | Notes                                   |
| --------------------- | ----------------------- | --------------------------------------- |
| iPhone, Safari        | Installed (Home Screen) | The target: iOS is the strictest.       |
| iPhone, Safari        | In a tab                | Seven-day eviction applies (see below). |
| Android phone, Chrome | Installed               |                                         |
| Android phone, Chrome | In a tab                |                                         |
| Desktop Chrome        | Installed               | `Install app` in the user menu.         |
| Desktop Firefox       | In a tab                | Firefox has no PWA install; tab only.   |
| Desktop Safari        | In a tab                |                                         |

## Per device

Tick each line, or write what happened. "Offline" means airplane mode, not just Wi-Fi off, unless
the line says otherwise.

### Install and first run

- [ ] Sign in, open a group, let it sync. The sync indicator shows "Synced".
- [ ] Install (`Install app`, or Share, then `Add to Home Screen` on iOS). It opens standalone with
      the bananasplit icon and no browser bar.
- [ ] Close the app completely and reopen it online: it lands on your groups.

### Cold offline start

- [ ] Enable airplane mode, then force-quit and reopen the app. It opens on your groups with data,
      no browser error page.
- [ ] Open a group, Balances and Recurring: values match what you saw online.
- [ ] Open an invalid address (`/nothing`): the app's "Page not found", not the browser's error.
- [ ] The indicator says "Offline". Group settings, "Create group" and "New link" are disabled
      with a reason.

### A day of airplane mode

- [ ] Add an expense in each split mode (evenly, shares, percentage, amount) and a reimbursement.
- [ ] Edit one expense and delete another. Each shows as waiting to sync; the badge counts them.
- [ ] Lock the phone, switch to other apps for an hour, come back: nothing lost, still waiting.
- [ ] Force-quit and reopen offline: the changes are still there and still waiting.
- [ ] Balances include the waiting changes.

### Reconnect

- [ ] Turn airplane mode off. Within about a minute the badge goes to "Synced" without touching
      anything. Open the web app on a computer: every expense is there once, with the same amounts.
- [ ] Repeat with a flaky connection: toggle airplane mode on and off every few seconds while
      changes are waiting. No expense appears twice anywhere.
- [ ] Two devices: edit the same expense on both, one offline. The conflict dialog offers both
      versions; each choice (keep mine, take theirs, edit) ends in a consistent state.

### Session

- [ ] Leave the app offline for longer than the token lifetime (`AUTH_TOKEN_DAYS`, default 30
      days; shorten it on the staging server). Open it: banner "Sign in again to sync your
      changes", data readable, changes still queued. Go online and sign in again: the queued
      changes sync.
- [ ] Sign out with waiting changes: the warning counts them; "Stay signed in" keeps them.

### Background and battery

- [ ] Add an expense offline, put the app in the background for 15 minutes with a connection, then
      return: it syncs by itself on return (there is no Background Sync on iOS).
- [ ] After an hour in the background, battery use of the app in the system's battery screen is
      negligible.

### Updates

- [ ] With the previous release installed, deploy the new one. Reopen online: "New version
      available" appears; Reload switches without losing the mirror or waiting changes.
- [ ] Open the app offline right after a deploy, before updating: the old version still works.

### Storage

- [ ] iOS in a Safari tab only: Safari removes site data after about seven days without use. Leave
      a tab-only profile unused for a week (or clear website data for the site in Settings), then
      open it: it resyncs everything and nothing waiting is silently lost (changes that never
      reached the server are lost with the data; installing to the Home Screen is the fix).
- [ ] After clearing the site's data in the browser settings the app signs you back in or asks you
      to, and resyncs.

## Results

Copy this into the release PR:

```
Release: vX.Y.Z    Date:    Tester:
iOS Safari installed:      pass / fail  (notes)
iOS Safari tab:            pass / fail
Android Chrome installed:  pass / fail
Android Chrome tab:        pass / fail
Desktop Chrome:            pass / fail
Desktop Firefox:           pass / fail
Desktop Safari:            pass / fail
```
