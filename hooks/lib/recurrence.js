// Generated from src/lib/groups/recurrence.ts by `npm run build:hooks`. Do not edit.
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

// src/lib/groups/recurrence.ts
var recurrence_exports = {};
__export(recurrence_exports, {
  anchorDayOf: () => anchorDayOf,
  mayOccur: () => mayOccur,
  nextOccurrence: () => nextOccurrence,
  nextRecurringDate: () => nextRecurringDate,
  nextRecurringOnOrAfter: () => nextRecurringOnOrAfter,
  remainingOccurrences: () => remainingOccurrences
});
module.exports = __toCommonJS(recurrence_exports);
var pad = (n) => String(n).padStart(2, "0");
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function parse(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}
function anchorDayOf(date) {
  var _a, _b;
  return (_b = (_a = parse(date)) == null ? void 0 : _a.day) != null ? _b : null;
}
function nextRecurringDate(rule, prior, anchorDay) {
  if (rule === "NONE") return prior;
  const parsed = parse(prior);
  if (!parsed) return null;
  const { year, month, day } = parsed;
  if (rule === "DAILY" || rule === "WEEKLY") {
    const next = new Date(Date.UTC(year, month - 1, day + (rule === "DAILY" ? 1 : 7)));
    return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
  }
  const totalMonths = year * 12 + (month - 1) + (rule === "MONTHLY" ? 1 : 12);
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = totalMonths % 12 + 1;
  const anchor = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : day;
  return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(anchor, daysInMonth(nextYear, nextMonth)))}`;
}
function nextOccurrence(date, rule) {
  return nextRecurringDate(rule, date);
}
function nextRecurringOnOrAfter(rule, prior, anchorDay, today) {
  let next = nextRecurringDate(rule, prior, anchorDay);
  while (next !== null && next < today) next = nextRecurringDate(rule, next, anchorDay);
  return next;
}
function mayOccur(endDate, next) {
  if (!next) return false;
  return !endDate || next <= endDate;
}
function remainingOccurrences(rule, prior, anchorDay, endDate, cap = 5e3) {
  if (!endDate) return null;
  let count = 0;
  let last = null;
  let next = nextRecurringDate(rule, prior, anchorDay);
  while (mayOccur(endDate, next)) {
    if (count >= cap) return null;
    last = next;
    count++;
    next = nextRecurringDate(rule, next, anchorDay);
  }
  return { count, last };
}
