# ADR: the split engine

Status: accepted, `engine v1` (bananasplit#12). Source: `src/lib/splits/`. Built for the hooks into
`hooks/lib/splits.js`.

## Context

An expense of `amount` minor units is split over up to 100 participants. Most groups have 2 to 20
people. Every participant's owed amount has to be a whole number of minor units, and the amounts
have to add up to the expense exactly. Spliit's `getExpenseShares` is the starting point:

- Hamilton (largest remainder) apportionment;
- rows sorted by participant id;
- ties broken by rotating the start position by `fnv1a(expenseId) % count`.

It has three weaknesses:

1. It recomputes on every read, so changing the algorithm rewrites history.
2. `amount * share` can pass 2^53 in BY_AMOUNT mode.
3. The rotation depends on positions, so when someone is added or removed, a different person
   absorbs the extra unit.

Weakness 1 is fixed outside the engine: the write route stores each owed amount in
`expense_paid_for.amount`, and balances sum the stored values. This ADR covers the engine itself.

## Public API

```ts
import { computeOwed, distribute, evenPercentages, SplitError } from '#lib/splits/index.js';

computeOwed({ seed, amount, splitMode, paidFor: [{ participant, shares }] }): Map<string, number>
distribute(amount, count, seed?): number[]
evenPercentages(count): number[] // 3 -> [3334, 3333, 3333], always sums to 10000
```

- `seed` is the expense id. The client mints it before saving, so the form preview, an offline
  apply and the server all produce the same split.
- `amount` is in minor units and is negative for an income.
- The result is keyed by participant id, in id order.
- `distribute` with a seed breaks ties by `tiePriority(seed, String(index))`. Without a seed, the
  extra units go to the first positions, for callers that choose the order themselves.
- Errors throw `SplitError` with a stable `code`:

  | `code`                      | Cause                                     |
  | --------------------------- | ----------------------------------------- |
  | `invalid-split-mode`        | Not one of the four split modes           |
  | `invalid-amount`            | Amount is not a safe integer              |
  | `amount-out-of-range`       | \|amount\| > 1,000,000,000                |
  | `invalid-weight`            | A share is not an integer >= 0            |
  | `total-weight-out-of-range` | Σ shares > 9,000,000 (ratio modes)        |
  | `invalid-count`             | Not 0..100 participants                   |
  | `duplicate-participant`     | The same participant appears twice        |
  | `amount-mismatch`           | BY_AMOUNT shares do not sum to \|amount\| |

`shares` per mode is the integer stored in `expense_paid_for.shares`:

| Mode            | `shares`                             | How the engine uses it                   |
| --------------- | ------------------------------------ | ---------------------------------------- |
| `EVENLY`        | 100 (ignored)                        | Weight 1 each                            |
| `BY_SHARES`     | shares x 100 (1.5 shares = 150)      | Ratio                                    |
| `BY_PERCENTAGE` | percent x 100 (33.33 % = 3333)       | Ratio; the API requires Σ = 10000        |
| `BY_AMOUNT`     | Minor units, as a positive magnitude | Owed amount, with the sign of the amount |

`normalizeShare` (`src/lib/shares.ts`) turns typed input into these weights. It stays outside the
engine because it parses with locale data (`Intl`) that the hooks runtime doesn't have.

## Guarantees

These hold for every valid input. Each one is a test (see [Tests](#tests)).

1. **Exact sum.** Σ owed == amount, and every owed amount is a safe integer and never `-0`. The
   one exception: when every weight is 0, everyone owes 0.
2. **Quota.** In EVENLY, BY_SHARES and BY_PERCENTAGE, each owed amount is `floor(q)` or `ceil(q)`
   of its exact quota `q = amount * weight / Σweight`. All amounts are >= 0 when amount >= 0, and
   <= 0 when amount < 0.
3. **BY_AMOUNT is taken as stated.** The engine returns each share signed like the amount. If the
   shares don't sum to |amount|, it throws `amount-mismatch` and never rescales.
4. **Order independence.** Any permutation of `paidFor` gives the same map.
5. **Determinism.** The same input always gives the same output, in every runtime.
6. **Sign symmetry.** `computeOwed(-a)` is the negation of `computeOwed(a)`, so an income mirrors
   the expense.
7. **Scale invariance.** Multiplying every weight by k > 0 changes nothing.
8. **Relabel invariance.** The multiset of (weight, owed) pairs does not depend on the ids or the
   seed. Only which of two equal-weight participants gets a tied unit does.
9. **EVENLY** gives max - min <= 1. A single participant gets everything.
10. **Tie stability.** If p gets a tied extra unit ahead of q, p still does in any other split of
    the same expense that contains both, whoever is added or removed.
11. **Safe integers.** Every intermediate is below 2^53 for valid input, and invalid input throws
    instead of computing.

## Algorithm

All arithmetic is on integers.

1. Validate the input, then sort entries by participant id. Ids compare by UTF-16 code unit, the
   same in every runtime.
2. For BY_AMOUNT, check Σ = |amount| and return the shares, signed like the amount.
3. Otherwise compute weights: 1 each for EVENLY, the stored shares for the other modes.
4. Apportion `m = |amount|`:
   1. Each participant gets `floor(m * w / W)`, where W is the total weight.
   2. `leftover = m - Σ floors`, which is always `< n`.
   3. The leftover units go one each to the entries with the largest remainder `m * w mod W`.
   4. Equal remainders go to the **larger weight** first, which gives the smaller relative error.
      After that, ties go by **`tiePriority(seed, participant)`**, lowest first, then by id.
5. Negate everything if the amount is negative. This is what makes guarantee 6 hold.

`tiePriority` is FNV-1a (32-bit) over `seed + "\0" + participant`, followed by the murmur3 `fmix32`
finalizer. Without the finalizer, ids that differ only in their last character would get
correlated priorities.

### Bounds

- |amount| <= `MAX_AMOUNT` = 1,000,000,000. This is `MAX_AMOUNT_MINOR`, the form's
  10,000,000.00 cap.
- Σweight <= `MAX_TOTAL_WEIGHT` = 9,000,000. That is 90,000 shares, or 100 participants at
  90,000 basis points each. The form rejects a larger total (`sharesTooLarge`).
- At most `MAX_PARTICIPANTS` = 100 entries.

With these bounds, `m * w <= 10^9 * 9 * 10^6 = 9 * 10^15`. Adding W gives at most
9.000000009 x 10^15, which is below 2^53 ≈ 9.007 x 10^15.

`divMod` (`int.ts`) is the engine's only division:

1. It starts from `Math.floor(x / d)`. For x < 2^53 the double quotient is off by at most one.
2. It then corrects the quotient until `0 <= x - q*d < d`.

`q*d` stays below `x + d`, which is safe. So the result is exact and no rounding depends on floating
point. A source-guard test checks that no other engine file contains `/`, `Math.round`, `**`,
`toFixed`, `parseFloat` or `BigInt`.

BY_AMOUNT never multiplies, which removes Spliit's 10^18 product. The write route and the form
already reject a mismatched sum. Spliit rescaled mismatched sums silently, and Spliit imports will
have to repair such rows explicitly.

## Candidates and measurements

Run with `node scripts/splits-measure.mjs`. It is seeded and deterministic, and every candidate
sees the same inputs.

| Candidate                  | Mean extra-unit spread | Worst spread | Order flips on removal | Quota violations | Even split spread > 1 | Sum errors |
| -------------------------- | ---------------------- | ------------ | ---------------------- | ---------------- | --------------------- | ---------- |
| Spliit rotation            | 36.9                   | 92           | 44.1 %                 | 0.00 %           | 0.00 %                | 0          |
| **Hash priority (chosen)** | 40.2                   | 86           | **0.0 %**              | 0.00 %           | 0.00 %                | 0          |
| Sainte-Laguë (Webster)     | 40.2                   | 86           | 0.0 %                  | 20.17 %          | 0.00 %                | 0          |
| Round, fix last            | 305.1                  | 868          | 32.7 %                 | 34.30 %          | 61.65 %               | 0          |

What the columns measure:

- **Extra-unit spread** (fairness):
  - Setup: 400 groups of 2 to 20 people, each with 1,000 even expenses of random amounts.
  - For each group: (most extra minor units any participant absorbed) - (fewest).
  - The table shows the mean over groups and the worst group.
- **Order flips on removal** (stability):
  - Setup: 5,000 even expenses with one participant removed.
  - Counted: the share of expenses where some pair of the remaining participants swaps who gets
    an extra unit.
- **Quota violations and even split spread:**
  - Setup: 20,000 weighted splits, 10 % of them with extreme weights (1 vs up to 400,000), plus
    20,000 even splits.

Findings:

- **Rotation vs hash.** Both are stateless and look equally random over time. Rotation is about
  10 % tighter in a group whose membership never changes, because it hands consecutive positions
  the extra units. That amounts to about 3 minor units of extra spread across 1,000 expenses, which is negligible.
  The cost is that 44 % of splits hand a tied unit to someone else when the participant set
  changes. With the hash, a participant's priority in an expense depends only on the expense and
  themselves.
- **Sainte-Laguë** matches Hamilton on even splits, where the two methods coincide. On weighted
  splits it breaks quota in 20 % of cases, meaning someone pays more than ceil of their exact
  share. That breaks guarantee 2, so it is rejected.
- **Round-then-fix-last** dumps the rounding error on one person. It breaks quota and even-split
  fairness, and is rejected.
- **A stateful ledger** ("whoever absorbed the most extra units so far gets fewer") was not
  simulated. It makes a split depend on every earlier expense, so editing or deleting an old
  expense, or replaying offline writes in another order, would change other expenses. It also
  conflicts with storing owed amounts once. Rejected. The stateless methods leave a long-run spread of about
  4 minor units per 100 expenses, which is not worth that cost.

## Decision

Hamilton apportionment, with ties broken by larger weight, then `tiePriority(expenseId,
participantId)`, then id. Plus:

- sign symmetry for incomes;
- BY_AMOUNT taken as stated;
- integer-only arithmetic within proven bounds.

It differs from Spliit in four ways:

- the tie-break;
- negative amounts mirror (Spliit: `distributeAmount(-9500, 3)` = `[-3166, -3167, -3167]`; here
  `[-3167, -3167, -3166]`);
- a mismatched BY_AMOUNT throws instead of being rescaled;
- the seed is required.

## One source, two runtimes

- `npm run build:hooks` bundles `src/lib/splits/index.ts` with esbuild into
  `hooks/lib/splits.js`: CommonJS, ES2017, no dependencies.
- The built file is committed. `src/lib/hooks-bundles.test.ts` fails if it is stale.
- The frontend imports the TypeScript source.
- In the hooks, load it inside a handler with ``require(`${__hooks}/lib/splits.js`)``.
- On PocketBase 0.43.1 (goja), the bundle has been checked to load and to give the same results as Node on sample inputs.
  Classes, `instanceof SplitError` and `Map` all work. goja does support BigInt, but the engine
  doesn't use it.
- Automated cross-runtime parity and mutation testing are bananasplit#59.

## Versioning

- `SPLIT_ENGINE_VERSION` is `engine v1`. `test/splits.golden.json` freezes its outputs.
- Any change that alters an output means:
  - bumping the version;
  - regenerating the fixtures;
  - adding a migration note here.
- Stored owed amounts are never recomputed implicitly. An old expense keeps its split until it is
  edited.

## Tests

All tests live in `src/lib/splits/test/` and run with `npm test`.

- **`engine.test.ts`**:
  - every case from Spliit's `shares.test.ts`, with the deliberate differences marked;
  - `distribute` and `evenPercentages`;
  - the weight-then-hash tie rule;
  - tie stability when a participant is removed (guarantee 10);
  - bounds: the largest amount and weights match the oracle, and one past each bound throws the
    right code;
  - the source guard.
- **`exhaustive.test.ts`**:
  - EVENLY: every amount in [-2000, 2000] x n in 1..20, checked against all invariants and the
    oracle;
  - `distribute` for n in 0..20, with and without a seed;
  - BY_SHARES over 258 enumerated weight vectors x every amount.
- **`properties.test.ts`** (fast-check, 1,000 runs each, with shrinking):
  - Inputs:
    - all four modes;
    - n biased to 2..20, plus 1, 50 and 100;
    - amounts up to the cap with both signs, shaped like 0-, 2- and 3-decimal currencies;
    - extreme weight ratios (1 vs 1,000,000).
  - Properties: the invariants, order independence, determinism, sign symmetry, scale invariance
    and relabel invariance.
  - Oracle comparison: 50,000 cases by default. For the nightly volume, run
    `SPLITS_ORACLE_RUNS=2000000 npm test -- src/lib/splits`.
- **`oracle.ts`** is an independent BigInt reference:
  - exact rationals, and the hash recomputed with BigInt modular arithmetic;
  - leftover units handed out one at a time by selection instead of a sort.
- **`golden.test.ts`** checks `splits.golden.json`:
  - curated cases: 1.00/3, 100.00/7, 0.01/20, 0.19/20, 100.00/13, JPY 100/3, KWD 1.000/7,
    shares 1:2:3, 33.33/33.33/33.34 %, BY_AMOUNT exact, incomes, the extremes, and Spliit's cases;
  - each case is also checked against the oracle.

## Balances and settle-up

Source: `src/lib/balances.ts` (pure TypeScript, integers only) and `src/lib/pb-mappers.ts`
(bananasplit#52). The engine decides what each participant owes; this layer only adds stored
amounts up.

- `getBalances(expenses)` takes `{ id, amount, paidBy, owed: [{ participantId, amount }] }`. Per
  participant it returns `paid` (the amounts they paid), `paidFor` (the stored owed amounts) and
  `total = paid - paidFor`. Shares are never recomputed. A reimbursement is an ordinary expense:
  the payer pays `amount`, the receiver owes it. `expenseToLedger` maps a PocketBase `expenses`
  record fetched with `expand: 'expense_paid_for_via_expense'` into that shape and throws if the
  expand is missing, because a missing expand would otherwise read as "nobody owes anything".
- In dev builds (`import.meta.env.DEV`) `getBalances` throws when an amount is not a safe integer,
  when an expense's owed amounts do not sum to its amount, or when the balances do not sum to 0.
- `getSuggestedReimbursements(balances)` pairs creditors in ascending id order with debtors in
  descending id order, and each transfer settles the smaller of the two remaining amounts. This is
  Spliit's algorithm; it depends on participant ids only, never on the order of the input.
  (Spliit's wording is "largest creditor against largest debtor", but it sorts by id, not by
  amount, and sorting by amount would break the stability below.)
- `getPublicBalances(reimbursements)` turns transfers back into balances.

Guarantees, all covered by property tests for 2..20 participants and 1..500 expenses in all four
split modes, with reimbursements and incomes:

1. Σ `total` is exactly 0 and Σ `paid` = Σ `paidFor` = Σ expense amounts.
2. At most n - 1 transfers; each is a positive integer from a debtor to a creditor, never to
   oneself.
3. Booking every suggestion (as a reimbursement expense) brings every balance to 0.
4. Expense order, owed-row order and participant order do not change balances or suggestions.
5. **Stability**: booking any one suggested transfer in full leaves the remaining suggestions
   exactly as they were. Picture creditors and debtors as two runs of intervals laid end to end on
   one axis, in the pairing order above; each transfer is the overlap of one creditor and one
   debtor interval. Booking a transfer deletes that overlap from both axes and shifts everything
   after it by the same amount, so the other overlaps keep their length and their pair.
6. Results equal an independent BigInt implementation in the test file.

### Spike: minimum number of transfers

`src/lib/balances-spike.test.ts` implements the optimal settle-up: partition the non-zero
balances into the maximum number of zero-sum groups with a bitmask DP over the 2^n subsets, then
settle each group with the greedy. The number of transfers is n minus the number of groups.

| Question                             | Result                                                                                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ever more transfers than the greedy? | No (property test, n <= 12). The greedy already settles each minimal group optimally.                                                                                         |
| Fewer transfers?                     | Often, on random balances: 24 % of cases at n = 6, 59 % at n = 8, 95 % at n = 12, saving about one transfer in six at n = 12. Real groups have more structure than this data. |
| Runtime at n = 20                    | 2 to 10 ms in Node (1 M subsets, 9 MB of typed arrays), well under the 50 ms limit, so no worker is needed.                                                                   |
| Booking one transfer keeps the rest? | **No.** The other suggestions changed in 1 % of cases at n = 6, 13 % at n = 8, 33 % at n = 10 and 48 % at n = 12.                                                             |

The instability is not a tie-break detail. Booking a transfer changes two balances, which can
create a zero-sum subset that did not exist before, and then a different partition is optimal. For
balances `[-12, 24, -19, -23, -19, 49]` (ids `p00`..`p05`) the optimal plan has 5 transfers
including `p03 -> p01: 5`. After booking it, `p01` and `p02` cancel out, and the plan becomes
`p02 -> p01: 19` instead of two transfers into `p05`.

**Decision: keep the greedy.** A suggestion list that reshuffles after someone pays one entry
breaks the payer's mental model ("I paid Alice, now the app wants me to pay Bob") and the "record
a payment" flow of the balances page (bananasplit#32). That is worth more than occasionally saving
one transfer. If minimum transfers are wanted later, offer them as an explicit "fewest payments" view that is
recomputed as a whole, never mixed into the stable list.
