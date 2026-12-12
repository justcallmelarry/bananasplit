# Importing a group from Spliit

**Groups → New group → Import a group** (or `/groups/import`) moves a group over from
[Spliit](https://spliit.app). It needs a connection, and any signed-in, verified account can do it.

## How

1. In Spliit, open the group and use **Export → JSON**. That downloads `Spliit Export - <date>.json`.
2. Pick the file on the import page. The app reads it in the browser and shows what it holds: the
   group, how many expenses and between which dates, the participants and the currency.
3. Choose where it goes:
   - **In a new group**, and which of the participants you are. Spliit has no accounts, so this is
     how your account gets linked to one of them. The other participants become guests who can
     join later through an invite link.
   - **In a group I already have.** People are matched by name (ignoring case) and the ones that
     are missing are added. The group must use the same currency as the export.
4. **Import.** You land on the group's expenses.

## What comes across

| In Spliit                               | Here                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| The group's name, information, currency | The same. The group is yours; you are its owner.                                                                                         |
| Participants                            | Participants (guests), one of them linked to you                                                                                         |
| Expenses                                | Expenses with the same date, title, amount, payer, split mode and shares, notes, reimbursement flag and foreign-currency amount and rate |
| Categories                              | Matched by group and name to the same categories; anything unknown, or no category, becomes General                                      |
| Recurring expenses                      | **Plain expenses.** Nothing repeats here: no recurring series is made, so nothing is added automatically afterwards                      |
| Receipt photos                          | Not part of Spliit's export                                                                                                              |
| Activity log                            | **Not imported.** The group's log starts with one entry, "imported N expenses from Spliit"                                               |

## The numbers come out the same

Spliit does not store what each person owes, it works it out again whenever it shows a balance.
bananasplit stores it. When a split does not divide evenly (€95 between three people) someone owes
one cent more, and which of them it is depends on the algorithm. Spliit's depends on the id of the
expense in Spliit, which is in the export, so the import stores exactly the amounts Spliit works
out (see [the split engine](splits.md#importing-from-spliit)). The balances and the suggested
reimbursements after the import are Spliit's, to the cent.

Expenses you add or edit afterwards use bananasplit's own split, whose tie-break differs from
Spliit's, so a later edit of an imported expense can move a cent from one person to another.

## Running it again

Every imported expense remembers its Spliit id (external source `spliit`), so the import is safe to
repeat. Choose "In a group I already have" and pick the group it made: expenses already there are
left alone, new ones are added, and the result says how many of each. An expense you deleted here
stays deleted. Expenses that were changed in Spliit after the first import are **not** updated.

## Expenses that cannot be imported

If some rows break the rules (a title shorter than two characters, an amount of zero, a split that
does not add up, a date that is not a date), nothing is imported and the page lists them. Fix them
in the file and try again, or choose **Import the rest** to leave them out; the result says how
many were left out. A file that is not a Spliit export, or has no participants, is refused at once.

## Limits

- At most 10,000 expenses per file, and a file of at most 24 MiB. A group that big is imported in
  one request that can take half a minute, so a reverse proxy needs a timeout of a minute or more
  (see [deployment](deployment.md#reverse-proxy)).
- Everything happens in one transaction: either the whole import is made or nothing is.
