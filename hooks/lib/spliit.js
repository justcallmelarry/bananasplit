// Generated from src/lib/import/spliit.ts by `npm run build:hooks`. Do not edit.
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// src/lib/import/spliit.ts
var spliit_exports = {};
__export(spliit_exports, {
  MAX_IMPORT_EXPENSES: () => MAX_IMPORT_EXPENSES,
  SPLIIT_SOURCE: () => SPLIIT_SOURCE,
  categoryLookupKey: () => categoryLookupKey,
  expenseBody: () => expenseBody,
  parseSpliitExport: () => parseSpliitExport,
  spliitOwed: () => spliitOwed,
  summarize: () => summarize
});
module.exports = __toCommonJS(spliit_exports);

// src/lib/rules.ts
var MAX_AMOUNT_MINOR = 1e9;

// src/lib/splits/spliit/compat.ts
function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function apportion(amount, shares, totalShares, offset) {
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
  const amounts = apportion(expense.amount, shares, totalShares, offset);
  return new Map(paidFors.map(({ participantId }, index) => [participantId, amounts[index]]));
}

// src/lib/import/spliit.ts
var SPLIIT_SOURCE = "spliit";
var MAX_IMPORT_EXPENSES = 1e4;
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var text = (value) => typeof value === "string" ? value : "";
function numberOrNull(value) {
  if (value === void 0 || value === null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : void 0;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return void 0;
}
function parseExpense(raw, index) {
  const row = isObject(raw) ? raw : {};
  const errors = {};
  const id = text(row.id);
  if (id === "") errors.id = "invalid";
  const date = text(row.expenseDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.expenseDate = "invalidDate";
  if (typeof row.amount !== "number" || !Number.isSafeInteger(row.amount))
    errors.amount = "invalid";
  const originalAmount = numberOrNull(row.originalAmount);
  if (originalAmount === void 0) errors.originalAmount = "invalid";
  const conversionRate = numberOrNull(row.conversionRate);
  if (conversionRate === void 0) errors.conversionRate = "invalid";
  const paidById = text(row.paidById);
  if (paidById === "") errors.paidBy = "invalid";
  const paidFor = [];
  if (!Array.isArray(row.paidFor)) errors.paidFor = "invalid";
  else {
    for (const entry of row.paidFor) {
      const item = isObject(entry) ? entry : {};
      if (typeof item.participantId !== "string" || !Number.isSafeInteger(item.shares)) {
        errors.paidFor = "invalid";
        break;
      }
      paidFor.push({ participantId: item.participantId, shares: item.shares });
    }
  }
  if (typeof row.splitMode !== "string") errors.splitMode = "invalid";
  if (Object.keys(errors).length) return { index, id, title: text(row.title), errors };
  const category = isObject(row.category) ? row.category : {};
  return {
    index,
    id,
    expenseDate: date,
    title: text(row.title),
    categoryGrouping: text(category.grouping),
    categoryName: text(category.name),
    amount: row.amount,
    originalAmount: originalAmount != null ? originalAmount : null,
    originalCurrency: text(row.originalCurrency),
    conversionRate: conversionRate != null ? conversionRate : null,
    paidById,
    paidFor,
    isReimbursement: row.isReimbursement === true,
    splitMode: row.splitMode,
    recurrenceRule: text(row.recurrenceRule) || "NONE",
    notes: text(row.notes)
  };
}
function parseSpliitExport(raw) {
  if (!isObject(raw) || typeof raw.name !== "string" || typeof raw.currency !== "string" || !Array.isArray(raw.participants) || !Array.isArray(raw.expenses)) {
    return { ok: false, error: "notAnExport" };
  }
  if (raw.expenses.length > MAX_IMPORT_EXPENSES) return { ok: false, error: "tooManyExpenses" };
  const participants = [];
  for (const entry of raw.participants) {
    if (!isObject(entry) || typeof entry.id !== "string" || typeof entry.name !== "string") {
      return { ok: false, error: "notAnExport" };
    }
    participants.push({ id: entry.id, name: entry.name });
  }
  if (participants.length === 0) return { ok: false, error: "noParticipants" };
  const expenses = [];
  const rejected = [];
  raw.expenses.forEach((entry, index) => {
    const parsed = parseExpense(entry, index);
    if ("errors" in parsed) rejected.push(parsed);
    else expenses.push(parsed);
  });
  return {
    ok: true,
    data: {
      name: raw.name,
      information: text(raw.information),
      currency: raw.currency,
      currencyCode: text(raw.currencyCode),
      participants,
      expenses,
      activities: Array.isArray(raw.activities) ? raw.activities.length : 0
    },
    rejected
  };
}
function summarize(data) {
  var _a, _b;
  const dates = data.expenses.map((e) => e.expenseDate).sort();
  return {
    expenses: data.expenses.length,
    firstDate: (_a = dates[0]) != null ? _a : "",
    lastDate: (_b = dates.at(-1)) != null ? _b : "",
    recurring: data.expenses.filter((e) => e.recurrenceRule !== "NONE").length
  };
}
var categoryLookupKey = (grouping, name) => `${grouping.trim().toLowerCase()}\0${name.trim().toLowerCase()}`;
function expenseBody(expense, directory) {
  const category = directory.categories.get(
    categoryLookupKey(expense.categoryGrouping, expense.categoryName)
  );
  const unknown = /* @__PURE__ */ new Set();
  const paidFor = expense.paidFor.map((entry) => {
    const participant = directory.participants.get(entry.participantId);
    if (participant === void 0) unknown.add(entry.participantId);
    return {
      participant: participant != null ? participant : "",
      shares: expense.splitMode === "EVENLY" ? 100 : entry.shares
    };
  });
  const paidBy = directory.participants.get(expense.paidById);
  return {
    body: {
      expenseDate: expense.expenseDate,
      title: expense.title,
      category: category != null ? category : "",
      amount: expense.amount,
      originalAmount: expense.originalAmount,
      originalCurrency: expense.originalCurrency,
      conversionRate: expense.conversionRate,
      paidBy: paidBy != null ? paidBy : "",
      paidFor,
      splitMode: expense.splitMode,
      isReimbursement: expense.isReimbursement,
      notes: expense.notes,
      externalId: expense.id,
      externalSource: SPLIIT_SOURCE
    },
    unknownParticipants: paidBy === void 0 || unknown.size > 0
  };
}
function spliitOwed(expense, participants) {
  const shares = spliitShares({
    id: expense.id,
    amount: expense.amount,
    splitMode: expense.splitMode,
    paidFor: expense.paidFor
  });
  const owed = /* @__PURE__ */ new Map();
  let total = 0;
  for (const [spliitId, amount] of shares) {
    const ours = participants.get(spliitId);
    if (ours === void 0 || !Number.isSafeInteger(amount) || Math.abs(amount) > MAX_AMOUNT_MINOR) {
      return null;
    }
    owed.set(ours, amount === 0 ? 0 : amount);
    total += amount;
  }
  return total === expense.amount && owed.size === expense.paidFor.length ? owed : null;
}
