// Generated from src/lib/splits/index.ts by `npm run build:hooks`. Do not edit.
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/lib/splits/index.ts
var index_exports = {};
__export(index_exports, {
  MAX_AMOUNT: () => MAX_AMOUNT,
  MAX_PARTICIPANTS: () => MAX_PARTICIPANTS,
  MAX_TOTAL_WEIGHT: () => MAX_TOTAL_WEIGHT,
  SPLIT_ENGINE_VERSION: () => SPLIT_ENGINE_VERSION,
  SplitError: () => SplitError,
  computeOwed: () => computeOwed,
  distribute: () => distribute,
  evenPercentages: () => evenPercentages,
  spliitShares: () => spliitShares,
  tiePriority: () => tiePriority
});
module.exports = __toCommonJS(index_exports);

// src/lib/rules.ts
var MAX_AMOUNT_MINOR = 1e9;
var EXPENSE_PAID_FOR = { min: 1, max: 100 };
var PERCENT_TOTAL = 1e4;

// src/lib/types.ts
var SPLIT_MODES = ["EVENLY", "BY_SHARES", "BY_PERCENTAGE", "BY_AMOUNT"];

// src/lib/splits/errors.ts
var SplitError = class extends Error {
  constructor(code, message) {
    super(message);
    __publicField(this, "code");
    this.name = "SplitError";
    this.code = code;
  }
};

// src/lib/splits/hash.ts
function tiePriority(seed, key) {
  let h = 2166136261;
  const text = seed + "\0" + key;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

// src/lib/splits/int.ts
function divMod(x, d) {
  const q = Math.floor(x / d);
  return [q, x - q * d];
}
function negate(x) {
  return x === 0 ? 0 : -x;
}

// src/lib/splits/engine.ts
var MAX_AMOUNT = MAX_AMOUNT_MINOR;
var MAX_TOTAL_WEIGHT = 9e6;
var MAX_PARTICIPANTS = EXPENSE_PAID_FOR.max;
function apportion(amount, weights, compareTies) {
  let total = 0;
  for (const w of weights) total += w;
  if (total === 0) return weights.map(() => 0);
  const magnitude = amount < 0 ? -amount : amount;
  const owed = [];
  const remainders = [];
  let distributed = 0;
  for (const w of weights) {
    const [q, r] = divMod(magnitude * w, total);
    owed.push(q);
    remainders.push(r);
    distributed += q;
  }
  const leftover = magnitude - distributed;
  const order = weights.map((_, i) => i);
  order.sort(
    (a, b) => remainders[b] - remainders[a] || weights[b] - weights[a] || compareTies(a, b)
  );
  for (let i = 0; i < leftover; i++) owed[order[i]] += 1;
  return amount < 0 ? owed.map(negate) : owed;
}
function checkAmount(amount) {
  if (!Number.isSafeInteger(amount)) {
    throw new SplitError("invalid-amount", `amount must be an integer, got ${amount}`);
  }
  if (amount > MAX_AMOUNT || amount < -MAX_AMOUNT) {
    throw new SplitError("amount-out-of-range", `|amount| must be <= ${MAX_AMOUNT}`);
  }
  return amount === 0 ? 0 : amount;
}
function checkCount(count) {
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_PARTICIPANTS) {
    throw new SplitError("invalid-count", `count must be 0..${MAX_PARTICIPANTS}, got ${count}`);
  }
}
function sumWeights(weights, limit, onExceed) {
  let total = 0;
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new SplitError("invalid-weight", `shares must be integers >= 0, got ${w}`);
    }
    total += w;
    if (total > limit) onExceed();
  }
  return total;
}
function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function computeOwed(input) {
  const { seed, splitMode, paidFor } = input;
  if (!SPLIT_MODES.includes(splitMode)) {
    throw new SplitError("invalid-split-mode", `unknown split mode ${String(splitMode)}`);
  }
  const amount = checkAmount(input.amount);
  checkCount(paidFor.length);
  const entries = [...paidFor].sort((a, b) => compareIds(a.participant, b.participant));
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].participant === entries[i - 1].participant) {
      throw new SplitError("duplicate-participant", `${entries[i].participant} appears twice`);
    }
  }
  const ids = entries.map((e) => e.participant);
  const weights = splitMode === "EVENLY" ? entries.map(() => 1) : entries.map((e) => e.shares);
  let owed;
  if (splitMode === "BY_AMOUNT") {
    const magnitude = amount < 0 ? -amount : amount;
    const mismatch = () => {
      throw new SplitError("amount-mismatch", `shares must sum to ${magnitude}`);
    };
    if (sumWeights(weights, magnitude, mismatch) !== magnitude) mismatch();
    owed = amount < 0 ? weights.map(negate) : weights;
  } else {
    sumWeights(weights, MAX_TOTAL_WEIGHT, () => {
      throw new SplitError(
        "total-weight-out-of-range",
        `total shares must be <= ${MAX_TOTAL_WEIGHT}`
      );
    });
    const priorities = ids.map((id) => tiePriority(seed, id));
    owed = apportion(
      amount,
      weights,
      (a, b) => priorities[a] - priorities[b] || compareIds(ids[a], ids[b])
    );
  }
  return new Map(ids.map((id, i) => [id, owed[i]]));
}
function distribute(amount, count, seed) {
  amount = checkAmount(amount);
  checkCount(count);
  const weights = Array.from({ length: count }, () => 1);
  if (seed === void 0) return apportion(amount, weights, (a, b) => a - b);
  const priorities = weights.map((_, i) => tiePriority(seed, String(i)));
  return apportion(amount, weights, (a, b) => priorities[a] - priorities[b] || a - b);
}
function evenPercentages(count) {
  return distribute(PERCENT_TOTAL, count);
}
var SPLIT_ENGINE_VERSION = "engine v1";

// src/lib/splits/spliit/compat.ts
function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function apportion2(amount, shares, totalShares, offset) {
  const count = shares.length;
  if (count === 0) return [];
  if (totalShares === 0) return shares.map(() => 0);
  const amounts = [];
  const remainders = [];
  let distributed = 0;
  shares.forEach((share, index) => {
    const exact = amount * share;
    const base = Math.floor(exact / totalShares);
    amounts.push(base);
    distributed += base;
    remainders.push({ index, remainder: exact - base * totalShares });
  });
  const remaining = amount - distributed;
  if (remaining === 0) return amounts;
  remainders.sort((a, b) => {
    if (a.remainder !== b.remainder) return b.remainder - a.remainder;
    const rotate = (index) => (index - offset + count) % count;
    return rotate(a.index) - rotate(b.index);
  });
  for (let i = 0; i < remaining; i++) {
    amounts[remainders[i].index] += 1;
  }
  return amounts;
}
function spliitShares(expense) {
  const paidFors = [...expense.paidFor].sort(
    (a, b) => a.participantId < b.participantId ? -1 : 1
  );
  const shares = expense.splitMode === "EVENLY" ? paidFors.map(() => 1) : paidFors.map(({ shares: shares2 }) => shares2);
  const totalShares = shares.reduce((sum, share) => sum + share, 0);
  const offset = expense.id && paidFors.length > 0 ? hashString(expense.id) % paidFors.length : 0;
  const amounts = apportion2(expense.amount, shares, totalShares, offset);
  return new Map(paidFors.map(({ participantId }, index) => [participantId, amounts[index]]));
}
