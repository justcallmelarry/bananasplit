# Working offline

Bananasplit is a PWA that keeps working without a connection: it opens, shows everything you can
see, and lets you add, edit and delete expenses. Changes wait in a queue and are sent when the
server can be reached again. The design is in [ARCHITECTURE.md](../ARCHITECTURE.md#offline-first);
this page is what a user or an operator needs to know.

## What works offline

- Opening the app, including a cold start from a closed app and a deep link to a page.
- Reading your groups, the global balance on the groups page (the server's figure for a group you
  have not opened yet, your own numbers for the ones on the device), expenses, balances, statistics, the activity log and the recurring list.
- Creating, editing and deleting expenses and reimbursements, and your own preferences. Balances
  include the waiting changes at once.
- Adding receipt photos or PDFs to an expense. They wait on the device (marked "Waiting to upload"), can be
  viewed and removed there, and upload before the expense when the connection returns. At most 50 MB
  of files can wait; past that the app asks you to connect first.
- Exchange rates: a rate you looked up before is saved on the device and used again offline, and
  you can always type the rate yourself. An expense that uses a saved or typed rate says so in the
  sync status until the server has it.
- Exporting a group to CSV or JSON, including changes that are still waiting to sync.
- Switching language and the regional format.

## What needs a connection

Each of these controls is disabled with an explanation while you are offline:

- Creating a group, group settings, members, invite links and group deletion.
- Your account (profile, email, password, deleting it).
- Pausing, resuming or stopping a recurring expense. (Creating one with an expense works offline.)
- Looking up a rate that was never looked up on this device (type it yourself).
- Seeing photos that are already on the server: only the ones waiting to upload are stored on the
  device.

## Installing it

Installing matters most on iPhone: Safari deletes a site's stored data after about seven days
without use, but not for an app on the home screen.

- **iPhone and iPad (Safari)**: Share, then **Add to Home Screen**. The user menu shows these
  instructions as "Add to Home Screen".
- **Android (Chrome)**: the user menu offers **Install app**, or use Chrome's menu.
- **Desktop Chrome and Edge**: **Install app** in the user menu or the address bar.
- Firefox on desktop has no installation; the app works in a tab.

## Sync and conflicts

- Every change gets its id on the device and is sent in order. A send that is cut off is simply
  sent again; the server stores the same change once.
- The navbar shows the state: synced, offline, syncing, or "N changes waiting". It opens a sheet
  that lists each waiting change, with Retry now and Discard.
- If somebody else changed or deleted the same expense while you were offline, the change is held
  and shows a **Conflict**: _Keep mine_ sends yours on top of the newer version, _Take theirs_
  drops yours, and for an expense that was deleted _Restore as new expense_ creates it again.
  Both versions are shown side by side with the differences marked. Other groups keep syncing
  meanwhile.
- A change the server refuses (for example, you were removed from the group) is held as **Failed**
  until you fix it in the form or discard it.
- A device that was away for longer than `TOMBSTONE_RETENTION_DAYS` (90 by default) downloads the
  group again instead of merging, so nothing deleted in the meantime comes back.

## Sessions and storage

- A sign-in lasts `AUTH_TOKEN_DAYS` (30 by default). If it has expired while you were offline the
  app still opens and queues changes; when it can reach the server it asks for your password
  once, keeps your queue, and continues.
- The data on the device is plain IndexedDB, like any web app's, and is deleted when you sign out.
  Signing out with changes still waiting asks first.
- If the browser removes that data (Safari's seven-day rule, or "clear site data"), the app tells
  you and downloads everything again. Changes still waiting in the queue are lost with it, which
  is the reason to install the app. The notice stays until you dismiss it.
- When the device is almost out of storage, or a change could not be saved on it, a warning at the
  top of the app says so and stays until there is room again.

## Testing it

`npm run e2e -- --project=offline` runs the scenarios against the production image in Chromium.
What a phone's operating system does to a PWA, it cannot prove, so run
[offline-test-checklist.md](offline-test-checklist.md) on real devices before a release.
