// Generated from src/lib/validation/index.ts by `npm run build:hooks`. Do not edit.
var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
var __objRest = (source, exclude) => {
  var target = {};
  for (var prop in source)
    if (__hasOwnProp.call(source, prop) && exclude.indexOf(prop) < 0)
      target[prop] = source[prop];
  if (source != null && __getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(source)) {
      if (exclude.indexOf(prop) < 0 && __propIsEnum.call(source, prop))
        target[prop] = source[prop];
    }
  return target;
};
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

// src/lib/validation/index.ts
var index_exports = {};
__export(index_exports, {
  EXTERNAL_ID_MAX: () => EXTERNAL_ID_MAX,
  EXTERNAL_SOURCE_MAX: () => EXTERNAL_SOURCE_MAX,
  GROUP_PARTICIPANTS: () => GROUP_PARTICIPANTS,
  MAX_AMOUNT_MINOR: () => MAX_AMOUNT_MINOR,
  PARTICIPANT_NAME: () => PARTICIPANT_NAME,
  getCurrency: () => getCurrency,
  isCalendarDate: () => isCalendarDate,
  parseExternalText: () => parseExternalText,
  parseStrictDecimal: () => parseStrictDecimal,
  resolveFriendlyBody: () => resolveFriendlyBody,
  textLength: () => textLength,
  validateCreateGroup: () => validateCreateGroup,
  validateExpenseInput: () => validateExpenseInput,
  validateJoinGroup: () => validateJoinGroup,
  validateParticipantName: () => validateParticipantName,
  validateUpdateGroup: () => validateUpdateGroup
});
module.exports = __toCommonJS(index_exports);

// src/lib/rules.ts
var GROUP_NAME = { min: 2, max: 50 };
var GROUP_INFORMATION_MAX = 1e4;
var GROUP_CURRENCY = { min: 1, max: 5 };
var CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
var PARTICIPANT_NAME = { min: 2, max: 50 };
var GROUP_PARTICIPANTS = { min: 1, max: 100 };
var EXPENSE_TITLE = { min: 2, max: 200 };
var EXPENSE_NOTES_MAX = 5e3;
var MAX_AMOUNT_MINOR = 1e9;
var EXPENSE_PAID_FOR = { min: 1, max: 100 };
var EXPENSE_DOCUMENTS_MAX = 100;
var SHARE_SCALE_DIGITS = 2;
var EVEN_SHARE = 100;
var PERCENT_TOTAL = 1e4;
var RECORD_ID_MAX = 15;
function textLength(value) {
  let n = 0;
  for (const _ of value) n++;
  return n;
}
function isCalendarDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// src/lib/validation/group-input.ts
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function limitedText(errors, path, value, { min, max }, keys) {
  if (typeof value !== "string") {
    errors[path] = "invalid";
    return "";
  }
  const text = value.trim();
  if (textLength(text) < min) errors[path] = keys.min;
  else if (textLength(text) > max) errors[path] = keys.max;
  return text;
}
function validateGroupBody(body, withMe) {
  if (!isObject(body)) return { value: null, errors: { "": "invalid" } };
  const errors = {};
  const lengthOnly = /* @__PURE__ */ new Set();
  const name = limitedText(errors, "name", body.name, GROUP_NAME, { min: "min2", max: "max50" });
  let information = "";
  if (body.information !== void 0) {
    if (typeof body.information !== "string") errors.information = "invalid";
    else if (textLength(body.information) > GROUP_INFORMATION_MAX) errors.information = "max10000";
    else information = body.information;
  }
  const currency = limitedText(errors, "currency", body.currency, GROUP_CURRENCY, {
    min: "min1",
    max: "max5"
  });
  let currencyCode = "";
  if (body.currencyCode !== void 0 && body.currencyCode !== null && body.currencyCode !== "") {
    if (typeof body.currencyCode !== "string") errors.currencyCode = "invalid";
    else if (!CURRENCY_CODE_PATTERN.test(body.currencyCode)) errors.currencyCode = "currencyCode";
    else currencyCode = body.currencyCode;
  }
  const participants = [];
  let participantsChecked = false;
  if (!Array.isArray(body.participants)) {
    errors.participants = "invalid";
  } else if (body.participants.length < GROUP_PARTICIPANTS.min) {
    errors.participants = "min1";
  } else if (body.participants.length > GROUP_PARTICIPANTS.max) {
    errors.participants = "max100";
  } else {
    participantsChecked = true;
    body.participants.forEach((item, i) => {
      if (!isObject(item)) {
        errors[`participants.${i}`] = "invalid";
        return;
      }
      const participantName = limitedText(
        errors,
        `participants.${i}.name`,
        item.name,
        PARTICIPANT_NAME,
        { min: "min2", max: "max50" }
      );
      const participant = { name: participantName };
      if (item.id !== void 0) {
        const path = `participants.${i}.id`;
        if (typeof item.id !== "string") {
          errors[path] = "invalid";
        } else {
          if (item.id.length < 1 || item.id.length > RECORD_ID_MAX) {
            errors[path] = "invalid";
            lengthOnly.add(path);
          }
          participant.id = item.id;
        }
      }
      participants.push(participant);
    });
  }
  const wrongType = Object.entries(errors).some(
    ([path, key]) => key === "invalid" && !lengthOnly.has(path)
  );
  if (participantsChecked && !wrongType) {
    const seen = /* @__PURE__ */ new Set();
    participants.forEach(({ name: participantName }, i) => {
      var _a, _b;
      const key = participantName.toLowerCase();
      if (seen.has(key)) (_b = errors[_a = `participants.${i}.name`]) != null ? _b : errors[_a] = "duplicateParticipantName";
      seen.add(key);
    });
  }
  let me = null;
  if (withMe && body.me !== void 0 && body.me !== null) {
    const isIndex = typeof body.me === "number" && Number.isInteger(body.me) && body.me >= 0;
    if (!isIndex) errors.me = "invalid";
    else if (participantsChecked && body.me >= body.participants.length) {
      errors.me = "invalid";
    } else me = body.me;
  }
  if (Object.keys(errors).length) return { value: null, errors };
  return { value: { name, information, currency, currencyCode, participants, me }, errors: null };
}
function validateCreateGroup(body) {
  const { value, errors } = validateGroupBody(body, true);
  if (errors) return { value: null, errors };
  return {
    value: __spreadProps(__spreadValues({}, value), { participants: value.participants.map(({ name }) => ({ name })) }),
    errors: null
  };
}
function validateUpdateGroup(body) {
  const withList = isObject(body) ? __spreadProps(__spreadValues({}, body), { participants: [{ name: "Ok" }] }) : body;
  const { value, errors } = validateGroupBody(withList, false);
  if (errors) return { value: null, errors };
  const _a = value, { me: _me, participants: _participants } = _a, rest = __objRest(_a, ["me", "participants"]);
  return { value: rest, errors: null };
}
function validateParticipantName(body) {
  if (!isObject(body)) return { value: null, errors: { "": "invalid" } };
  const errors = {};
  const name = limitedText(errors, "name", body.name, PARTICIPANT_NAME, {
    min: "min2",
    max: "max50"
  });
  if (Object.keys(errors).length) return { value: null, errors };
  return { value: { name }, errors: null };
}

// src/lib/validation/invite-input.ts
function validateJoinGroup(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { value: null, errors: { "": "invalid" } };
  }
  const { participantId, newParticipantName, noParticipant } = body;
  const errors = {};
  let typeError = false;
  if (participantId !== void 0) {
    if (typeof participantId !== "string") typeError = true;
    if (typeof participantId !== "string" || participantId.length < 1 || participantId.length > RECORD_ID_MAX) {
      errors.participantId = "invalid";
    }
  }
  let name = "";
  if (newParticipantName !== void 0) {
    if (typeof newParticipantName !== "string") {
      typeError = true;
      errors.newParticipantName = "invalid";
    } else {
      name = newParticipantName.trim();
      if (textLength(name) < PARTICIPANT_NAME.min) errors.newParticipantName = "min2";
      else if (textLength(name) > PARTICIPANT_NAME.max) errors.newParticipantName = "max50";
    }
  }
  if (noParticipant !== void 0 && noParticipant !== true) {
    typeError = true;
    errors.noParticipant = "invalid";
  }
  const chosen = [participantId, newParticipantName, noParticipant].filter((x) => x !== void 0);
  if (!typeError && chosen.length !== 1) errors[""] = "chooseParticipant";
  if (Object.keys(errors).length) return { value: null, errors };
  if (participantId !== void 0) {
    return {
      value: {
        participantId,
        newParticipantName: null,
        noParticipant: false
      },
      errors: null
    };
  }
  if (newParticipantName !== void 0) {
    return {
      value: { participantId: null, newParticipantName: name, noParticipant: false },
      errors: null
    };
  }
  return {
    value: { participantId: null, newParticipantName: null, noParticipant: true },
    errors: null
  };
}

// src/lib/groups/recurrence.ts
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

// src/lib/types.ts
var SPLIT_MODES = ["EVENLY", "BY_SHARES", "BY_PERCENTAGE", "BY_AMOUNT"];
var RECURRENCE_RULES = ["NONE", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

// src/lib/splits/engine.ts
var MAX_TOTAL_WEIGHT = 9e6;
var MAX_PARTICIPANTS = EXPENSE_PAID_FOR.max;

// src/lib/validation/expense-input.ts
var EXTERNAL_ID_MAX = 128;
var EXTERNAL_SOURCE_MAX = 64;
function isObject2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
function parseExternalText(value, max) {
  if (value === void 0 || value === null) return { text: "", error: null };
  if (typeof value !== "string") return { text: "", error: "invalid" };
  const text = value.trim();
  if (CONTROL_CHARACTERS.test(text)) return { text: "", error: "invalid" };
  if (textLength(text) > max) return { text: "", error: `max${max}` };
  return { text, error: null };
}
function recurrenceEndError(endDate, rule, expenseDate) {
  if (!isCalendarDate(endDate)) return "invalidDate";
  if (!isCalendarDate(expenseDate)) return null;
  const next = nextRecurringDate(rule, expenseDate);
  return next !== null && endDate < next ? "endBeforeNext" : null;
}
var isRecordId = (value) => value.length >= 1 && value.length <= RECORD_ID_MAX;
var absent = (value) => value === void 0 || value === null;
function amountError(amount) {
  if (!Number.isSafeInteger(amount)) return "invalidNumber";
  if (amount === 0) return "amountNotZero";
  if (Math.abs(amount) > MAX_AMOUNT_MINOR) return "amountTenMillion";
  return null;
}
function validateExpenseInput(body, today) {
  if (!isObject2(body)) return { value: null, errors: { "": "invalid" } };
  const errors = {};
  let aborted = false;
  const fail = (path, key) => {
    var _a;
    (_a = errors[path]) != null ? _a : errors[path] = key;
  };
  const typeError = (path, key = "invalid") => {
    fail(path, key);
    aborted = true;
  };
  let expenseDate = today;
  let dateValid = true;
  if (body.expenseDate !== void 0) {
    if (typeof body.expenseDate !== "string") typeError("expenseDate");
    else if (!isCalendarDate(body.expenseDate)) {
      fail("expenseDate", "invalidDate");
      dateValid = false;
    } else expenseDate = body.expenseDate;
  }
  let title = "";
  if (body.title === void 0) typeError("title", "titleRequired");
  else if (typeof body.title !== "string") typeError("title");
  else {
    title = body.title.trim();
    if (textLength(title) < EXPENSE_TITLE.min) fail("title", "min2");
    else if (textLength(title) > EXPENSE_TITLE.max) fail("title", "max200");
  }
  let category = "";
  if (!absent(body.category)) {
    if (typeof body.category !== "string") typeError("category");
    else if (body.category !== "" && !isRecordId(body.category)) fail("category", "invalid");
    else category = body.category;
  }
  let amount = 0;
  if (body.amount === void 0) typeError("amount", "amountRequired");
  else if (typeof body.amount !== "number") typeError("amount");
  else {
    const message = amountError(body.amount);
    if (message) typeError("amount", message);
    else amount = body.amount;
  }
  let originalAmount = null;
  if (!absent(body.originalAmount)) {
    if (typeof body.originalAmount !== "number") typeError("originalAmount");
    else originalAmount = body.originalAmount;
  }
  let originalCurrency = "";
  if (!absent(body.originalCurrency) && body.originalCurrency !== "") {
    if (typeof body.originalCurrency !== "string") typeError("originalCurrency");
    else if (!CURRENCY_CODE_PATTERN.test(body.originalCurrency)) {
      fail("originalCurrency", "currencyCode");
    } else originalCurrency = body.originalCurrency;
  }
  let conversionRate = null;
  if (!absent(body.conversionRate)) {
    if (typeof body.conversionRate !== "number") typeError("conversionRate");
    else if (!(body.conversionRate > 0)) fail("conversionRate", "ratePositive");
    else conversionRate = body.conversionRate;
  }
  let paidBy = "";
  if (body.paidBy === void 0) typeError("paidBy", "paidByRequired");
  else if (typeof body.paidBy !== "string") typeError("paidBy");
  else if (body.paidBy === "") fail("paidBy", "paidByRequired");
  else if (body.paidBy.length > RECORD_ID_MAX) fail("paidBy", "invalid");
  else paidBy = body.paidBy;
  const rows = [];
  let rowsUsable = false;
  if (!Array.isArray(body.paidFor)) typeError("paidFor");
  else if (body.paidFor.length > EXPENSE_PAID_FOR.max) typeError("paidFor", "max100");
  else {
    const list2 = body.paidFor;
    let rowTypeError = false;
    list2.forEach((item, i) => {
      if (!isObject2(item)) {
        typeError(`paidFor.${i}`);
        rowTypeError = true;
        return;
      }
      if (typeof item.participant !== "string") {
        typeError(`paidFor.${i}.participant`);
        rowTypeError = true;
      } else if (!isRecordId(item.participant)) fail(`paidFor.${i}.participant`, "invalid");
      if (typeof item.shares !== "number") {
        typeError(`paidFor.${i}.shares`);
        rowTypeError = true;
      }
      rows.push({ participant: String(item.participant), shares: item.shares });
    });
    if (list2.length < EXPENSE_PAID_FOR.min) fail("paidFor", "paidForMin1");
    if (!rowTypeError) {
      rowsUsable = true;
      const seen = /* @__PURE__ */ new Set();
      rows.forEach(({ participant }, i) => {
        if (seen.has(participant)) fail(`paidFor.${i}.participant`, "duplicateParticipant");
        seen.add(participant);
      });
      rows.forEach(({ shares }, i) => {
        if (!Number.isSafeInteger(shares)) fail(`paidFor.${i}.shares`, "invalidNumber");
        else if (shares <= 0) fail("paidFor", "noZeroShares");
      });
    }
  }
  let splitMode = "EVENLY";
  if (body.splitMode !== void 0) {
    if (!SPLIT_MODES.includes(body.splitMode)) typeError("splitMode");
    else splitMode = body.splitMode;
  }
  let isReimbursement = false;
  if (body.isReimbursement !== void 0) {
    if (typeof body.isReimbursement !== "boolean") typeError("isReimbursement");
    else isReimbursement = body.isReimbursement;
  }
  const documents = [];
  if (body.documents !== void 0) {
    if (!Array.isArray(body.documents)) typeError("documents");
    else if (body.documents.length > EXPENSE_DOCUMENTS_MAX) typeError("documents", "max100");
    else {
      body.documents.forEach((id, i) => {
        if (typeof id !== "string") typeError(`documents.${i}`);
        else if (!isRecordId(id)) fail(`documents.${i}`, "invalid");
        else if (!documents.includes(id)) documents.push(id);
      });
    }
  }
  let notes = "";
  if (!absent(body.notes)) {
    if (typeof body.notes !== "string") typeError("notes");
    else if (textLength(body.notes) > EXPENSE_NOTES_MAX) fail("notes", "max5000");
    else notes = body.notes;
  }
  let recurrence = null;
  if (!absent(body.recurrence)) {
    if (!isObject2(body.recurrence)) typeError("recurrence");
    else {
      const rule = body.recurrence.rule;
      const endDate = body.recurrence.endDate;
      if (!RECURRENCE_RULES.includes(rule)) typeError("recurrence.rule");
      else if (rule !== "NONE") recurrence = { rule };
      if (endDate !== void 0 && endDate !== null && typeof endDate !== "string") {
        typeError("recurrence.endDate");
      } else if (recurrence && endDate !== void 0) recurrence.endDate = endDate;
    }
  }
  const externalText = (key, max) => {
    const parsed = parseExternalText(body[key], max);
    if (parsed.error === "invalid") typeError(key);
    else if (parsed.error) fail(key, parsed.error);
    return parsed.text;
  };
  const externalId = externalText("externalId", EXTERNAL_ID_MAX);
  const externalSource = externalText("externalSource", EXTERNAL_SOURCE_MAX);
  if (!aborted && rowsUsable) {
    const weights = rows.map(
      ({ shares }) => splitMode === "EVENLY" ? EVEN_SHARE : Number.isSafeInteger(shares) ? shares : 0
    );
    const sum = weights.reduce((acc, w) => acc + w, 0);
    if (splitMode === "BY_AMOUNT" && sum !== Math.abs(amount)) fail("paidFor", "amountSum");
    if (splitMode === "BY_SHARES" && sum > MAX_TOTAL_WEIGHT) fail("paidFor", "sharesTooLarge");
    if (splitMode === "BY_PERCENTAGE" && sum !== PERCENT_TOTAL) fail("paidFor", "percentageSum");
  }
  if (!aborted && (recurrence == null ? void 0 : recurrence.endDate)) {
    const message = recurrenceEndError(
      recurrence.endDate,
      recurrence.rule,
      dateValid ? expenseDate : ""
    );
    if (message) fail("recurrence.endDate", message);
  }
  if (!aborted && originalAmount !== null) {
    const message = amountError(originalAmount);
    if (message) fail("originalAmount", message);
  }
  const hasOriginalAmount = !absent(body.originalAmount);
  const hasOriginalCurrency = !absent(body.originalCurrency) && body.originalCurrency !== "";
  const hasRate = !absent(body.conversionRate);
  if (!aborted && (hasOriginalAmount || hasOriginalCurrency || hasRate)) {
    if (!hasOriginalAmount) fail("originalAmount", "originalAmountRequired");
    if (!hasOriginalCurrency) fail("originalCurrency", "originalCurrencyRequired");
    if (!hasRate) fail("conversionRate", "conversionRateRequired");
  }
  if (Object.keys(errors).length) return { value: null, errors };
  return {
    value: {
      expenseDate,
      title,
      category,
      amount,
      originalAmount,
      originalCurrency,
      conversionRate,
      paidBy,
      paidFor: rows.map(({ participant, shares }) => ({
        participant,
        shares: splitMode === "EVENLY" ? EVEN_SHARE : shares
      })),
      splitMode,
      isReimbursement,
      notes,
      recurrence,
      documents,
      externalId,
      externalSource
    },
    errors: null
  };
}

// src/lib/currency-data.json
var currency_data_default = {
  USD: {
    name: "US Dollar",
    symbol_native: "$",
    symbol: "$",
    code: "USD",
    name_plural: "US dollars",
    rounding: 0,
    decimal_digits: 2
  },
  EUR: {
    name: "Euro",
    symbol_native: "\u20AC",
    symbol: "\u20AC",
    code: "EUR",
    name_plural: "euros",
    rounding: 0,
    decimal_digits: 2
  },
  JPY: {
    name: "Japanese Yen",
    symbol_native: "\uFFE5",
    symbol: "\xA5",
    code: "JPY",
    name_plural: "Japanese yen",
    rounding: 0,
    decimal_digits: 0
  },
  BGN: {
    name: "Bulgarian Lev",
    symbol_native: "\u043B\u0432.",
    symbol: "BGN",
    code: "BGN",
    name_plural: "Bulgarian leva",
    rounding: 0,
    decimal_digits: 2
  },
  CZK: {
    name: "Czech Koruna",
    symbol_native: "K\u010D",
    symbol: "K\u010D",
    code: "CZK",
    name_plural: "Czech Republic korunas",
    rounding: 0,
    decimal_digits: 2
  },
  DKK: {
    name: "Danish Krone",
    symbol_native: "kr",
    symbol: "Dkr",
    code: "DKK",
    name_plural: "Danish kroner",
    rounding: 0,
    decimal_digits: 2
  },
  GBP: {
    name: "British Pound",
    symbol_native: "\xA3",
    symbol: "\xA3",
    code: "GBP",
    name_plural: "British pounds sterling",
    rounding: 0,
    decimal_digits: 2
  },
  HUF: {
    name: "Hungarian Forint",
    symbol_native: "Ft",
    symbol: "Ft",
    code: "HUF",
    name_plural: "Hungarian forints",
    rounding: 0,
    decimal_digits: 0
  },
  PLN: {
    name: "Polish Zloty",
    symbol_native: "z\u0142",
    symbol: "z\u0142",
    code: "PLN",
    name_plural: "Polish zlotys",
    rounding: 0,
    decimal_digits: 2
  },
  RON: {
    name: "Romanian Leu",
    symbol_native: "RON",
    symbol: "RON",
    code: "RON",
    name_plural: "Romanian lei",
    rounding: 0,
    decimal_digits: 2
  },
  SEK: {
    name: "Swedish Krona",
    symbol_native: "kr",
    symbol: "Skr",
    code: "SEK",
    name_plural: "Swedish kronor",
    rounding: 0,
    decimal_digits: 2
  },
  CHF: {
    name: "Swiss Franc",
    symbol_native: "CHF",
    symbol: "CHF",
    code: "CHF",
    name_plural: "Swiss francs",
    rounding: 0.05,
    decimal_digits: 2
  },
  ISK: {
    name: "Icelandic Kr\xF3na",
    symbol_native: "kr",
    symbol: "Ikr",
    code: "ISK",
    name_plural: "Icelandic kr\xF3nur",
    rounding: 0,
    decimal_digits: 0
  },
  NOK: {
    name: "Norwegian Krone",
    symbol_native: "kr",
    symbol: "Nkr",
    code: "NOK",
    name_plural: "Norwegian kroner",
    rounding: 0,
    decimal_digits: 2
  },
  TRY: {
    name: "Turkish Lira",
    symbol_native: "\u20BA",
    symbol: "TL",
    code: "TRY",
    name_plural: "Turkish Lira",
    rounding: 0,
    decimal_digits: 2
  },
  AUD: {
    name: "Australian Dollar",
    symbol_native: "$",
    symbol: "AU$",
    code: "AUD",
    name_plural: "Australian dollars",
    rounding: 0,
    decimal_digits: 2
  },
  BRL: {
    name: "Brazilian Real",
    symbol_native: "R$",
    symbol: "R$",
    code: "BRL",
    name_plural: "Brazilian reals",
    rounding: 0,
    decimal_digits: 2
  },
  CAD: {
    name: "Canadian Dollar",
    symbol_native: "$",
    symbol: "CA$",
    code: "CAD",
    name_plural: "Canadian dollars",
    rounding: 0,
    decimal_digits: 2
  },
  CNY: {
    name: "Chinese Yuan",
    symbol_native: "CN\xA5",
    symbol: "CN\xA5",
    code: "CNY",
    name_plural: "Chinese yuan",
    rounding: 0,
    decimal_digits: 2
  },
  HKD: {
    name: "Hong Kong Dollar",
    symbol_native: "$",
    symbol: "HK$",
    code: "HKD",
    name_plural: "Hong Kong dollars",
    rounding: 0,
    decimal_digits: 2
  },
  IDR: {
    name: "Indonesian Rupiah",
    symbol_native: "Rp",
    symbol: "Rp",
    code: "IDR",
    name_plural: "Indonesian rupiahs",
    rounding: 0,
    decimal_digits: 0
  },
  ILS: {
    name: "Israeli New Shekel",
    symbol_native: "\u20AA",
    symbol: "\u20AA",
    code: "ILS",
    name_plural: "Israeli new sheqels",
    rounding: 0,
    decimal_digits: 2
  },
  INR: {
    name: "Indian Rupee",
    symbol_native: "\u099F\u0995\u09BE",
    symbol: "Rs",
    code: "INR",
    name_plural: "Indian rupees",
    rounding: 0,
    decimal_digits: 2
  },
  KRW: {
    name: "South Korean Won",
    symbol_native: "\u20A9",
    symbol: "\u20A9",
    code: "KRW",
    name_plural: "South Korean won",
    rounding: 0,
    decimal_digits: 0
  },
  MKD: {
    name: "Macedonian Denar",
    symbol_native: "MKD",
    symbol: "MKD",
    code: "MKD",
    name_plural: "Macedonian denari",
    rounding: 0,
    decimal_digits: 2
  },
  MXN: {
    name: "Mexican Peso",
    symbol_native: "$",
    symbol: "MX$",
    code: "MXN",
    name_plural: "Mexican pesos",
    rounding: 0,
    decimal_digits: 2
  },
  MYR: {
    name: "Malaysian Ringgit",
    symbol_native: "RM",
    symbol: "RM",
    code: "MYR",
    name_plural: "Malaysian ringgits",
    rounding: 0,
    decimal_digits: 2
  },
  NZD: {
    name: "New Zealand Dollar",
    symbol_native: "$",
    symbol: "NZ$",
    code: "NZD",
    name_plural: "New Zealand dollars",
    rounding: 0,
    decimal_digits: 2
  },
  PHP: {
    name: "Philippine Peso",
    symbol_native: "\u20B1",
    symbol: "\u20B1",
    code: "PHP",
    name_plural: "Philippine pesos",
    rounding: 0,
    decimal_digits: 2
  },
  SGD: {
    name: "Singapore Dollar",
    symbol_native: "$",
    symbol: "S$",
    code: "SGD",
    name_plural: "Singapore dollars",
    rounding: 0,
    decimal_digits: 2
  },
  THB: {
    name: "Thai Baht",
    symbol_native: "\u0E3F",
    symbol: "\u0E3F",
    code: "THB",
    name_plural: "Thai baht",
    rounding: 0,
    decimal_digits: 2
  },
  VND: {
    name: "Vietnamese Dong",
    symbol_native: "\u20AB",
    symbol: "\u20AB",
    code: "VND",
    name_plural: "Vietnamese dong",
    rounding: 0,
    decimal_digits: 0
  },
  ZAR: {
    name: "South African Rand",
    symbol_native: "R",
    symbol: "R",
    code: "ZAR",
    name_plural: "South African rand",
    rounding: 0,
    decimal_digits: 2
  },
  COP: {
    name: "Colombian Peso",
    symbol_native: "$",
    symbol: "CO$",
    code: "COP",
    name_plural: "Colombian pesos",
    rounding: 0,
    decimal_digits: 0
  },
  MAD: {
    name: "Moroccan Dirham",
    symbol_native: "\u062F.\u0645.\u200F",
    symbol: "MAD",
    code: "MAD",
    name_plural: "Moroccan dirhams",
    rounding: 0,
    decimal_digits: 2
  },
  AED: {
    name: "United Arab Emirates Dirham",
    symbol_native: "\u062F.\u0625.\u200F",
    symbol: "AED",
    code: "AED",
    name_plural: "UAE dirhams",
    rounding: 0,
    decimal_digits: 2
  },
  AFN: {
    name: "Afghan Afghani",
    symbol_native: "\u060B",
    symbol: "Af",
    code: "AFN",
    name_plural: "Afghan Afghanis",
    rounding: 0,
    decimal_digits: 0
  },
  ALL: {
    name: "Albanian Lek",
    symbol_native: "Lek",
    symbol: "ALL",
    code: "ALL",
    name_plural: "Albanian lek\xEB",
    rounding: 0,
    decimal_digits: 0
  },
  AMD: {
    name: "Armenian Dram",
    symbol_native: "\u0564\u0580.",
    symbol: "AMD",
    code: "AMD",
    name_plural: "Armenian drams",
    rounding: 0,
    decimal_digits: 0
  },
  ARS: {
    name: "Argentine Peso",
    symbol_native: "$",
    symbol: "AR$",
    code: "ARS",
    name_plural: "Argentine pesos",
    rounding: 0,
    decimal_digits: 2
  },
  AZN: {
    name: "Azerbaijani Manat",
    symbol_native: "\u043C\u0430\u043D.",
    symbol: "man.",
    code: "AZN",
    name_plural: "Azerbaijani manats",
    rounding: 0,
    decimal_digits: 2
  },
  BAM: {
    name: "Bosnia-Herzegovina Convertible Mark",
    symbol_native: "KM",
    symbol: "KM",
    code: "BAM",
    name_plural: "Bosnia-Herzegovina convertible marks",
    rounding: 0,
    decimal_digits: 2
  },
  BDT: {
    name: "Bangladeshi Taka",
    symbol_native: "\u09F3",
    symbol: "Tk",
    code: "BDT",
    name_plural: "Bangladeshi takas",
    rounding: 0,
    decimal_digits: 2
  },
  BHD: {
    name: "Bahraini Dinar",
    symbol_native: "\u062F.\u0628.\u200F",
    symbol: "BD",
    code: "BHD",
    name_plural: "Bahraini dinars",
    rounding: 0,
    decimal_digits: 3
  },
  BIF: {
    name: "Burundian Franc",
    symbol_native: "FBu",
    symbol: "FBu",
    code: "BIF",
    name_plural: "Burundian francs",
    rounding: 0,
    decimal_digits: 0
  },
  BND: {
    name: "Brunei Dollar",
    symbol_native: "$",
    symbol: "BN$",
    code: "BND",
    name_plural: "Brunei dollars",
    rounding: 0,
    decimal_digits: 2
  },
  BOB: {
    name: "Bolivian Boliviano",
    symbol_native: "Bs",
    symbol: "Bs",
    code: "BOB",
    name_plural: "Bolivian bolivianos",
    rounding: 0,
    decimal_digits: 2
  },
  BWP: {
    name: "Botswanan Pula",
    symbol_native: "P",
    symbol: "BWP",
    code: "BWP",
    name_plural: "Botswanan pulas",
    rounding: 0,
    decimal_digits: 2
  },
  BYN: {
    name: "Belarusian Ruble",
    symbol_native: "\u0440\u0443\u0431.",
    symbol: "Br",
    code: "BYN",
    name_plural: "Belarusian rubles",
    rounding: 0,
    decimal_digits: 2
  },
  BZD: {
    name: "Belize Dollar",
    symbol_native: "$",
    symbol: "BZ$",
    code: "BZD",
    name_plural: "Belize dollars",
    rounding: 0,
    decimal_digits: 2
  },
  CDF: {
    name: "Congolese Franc",
    symbol_native: "FrCD",
    symbol: "CDF",
    code: "CDF",
    name_plural: "Congolese francs",
    rounding: 0,
    decimal_digits: 2
  },
  CLP: {
    name: "Chilean Peso",
    symbol_native: "$",
    symbol: "CL$",
    code: "CLP",
    name_plural: "Chilean pesos",
    rounding: 0,
    decimal_digits: 0
  },
  CRC: {
    name: "Costa Rican Col\xF3n",
    symbol_native: "\u20A1",
    symbol: "\u20A1",
    code: "CRC",
    name_plural: "Costa Rican col\xF3ns",
    rounding: 0,
    decimal_digits: 0
  },
  CVE: {
    name: "Cape Verdean Escudo",
    symbol_native: "CV$",
    symbol: "CV$",
    code: "CVE",
    name_plural: "Cape Verdean escudos",
    rounding: 0,
    decimal_digits: 2
  },
  DJF: {
    name: "Djiboutian Franc",
    symbol_native: "Fdj",
    symbol: "Fdj",
    code: "DJF",
    name_plural: "Djiboutian francs",
    rounding: 0,
    decimal_digits: 0
  },
  DOP: {
    name: "Dominican Peso",
    symbol_native: "RD$",
    symbol: "RD$",
    code: "DOP",
    name_plural: "Dominican pesos",
    rounding: 0,
    decimal_digits: 2
  },
  DZD: {
    name: "Algerian Dinar",
    symbol_native: "\u062F.\u062C.\u200F",
    symbol: "DA",
    code: "DZD",
    name_plural: "Algerian dinars",
    rounding: 0,
    decimal_digits: 2
  },
  EGP: {
    name: "Egyptian Pound",
    symbol_native: "\u062C.\u0645.\u200F",
    symbol: "EGP",
    code: "EGP",
    name_plural: "Egyptian pounds",
    rounding: 0,
    decimal_digits: 2
  },
  ERN: {
    name: "Eritrean Nakfa",
    symbol_native: "Nfk",
    symbol: "Nfk",
    code: "ERN",
    name_plural: "Eritrean nakfas",
    rounding: 0,
    decimal_digits: 2
  },
  ETB: {
    name: "Ethiopian Birr",
    symbol_native: "Br",
    symbol: "Br",
    code: "ETB",
    name_plural: "Ethiopian birrs",
    rounding: 0,
    decimal_digits: 2
  },
  GEL: {
    name: "Georgian Lari",
    symbol_native: "GEL",
    symbol: "GEL",
    code: "GEL",
    name_plural: "Georgian laris",
    rounding: 0,
    decimal_digits: 2
  },
  GHS: {
    name: "Ghanaian Cedi",
    symbol_native: "GH\u20B5",
    symbol: "GH\u20B5",
    code: "GHS",
    name_plural: "Ghanaian cedis",
    rounding: 0,
    decimal_digits: 2
  },
  GNF: {
    name: "Guinean Franc",
    symbol_native: "FG",
    symbol: "FG",
    code: "GNF",
    name_plural: "Guinean francs",
    rounding: 0,
    decimal_digits: 0
  },
  GTQ: {
    name: "Guatemalan Quetzal",
    symbol_native: "Q",
    symbol: "GTQ",
    code: "GTQ",
    name_plural: "Guatemalan quetzals",
    rounding: 0,
    decimal_digits: 2
  },
  HNL: {
    name: "Honduran Lempira",
    symbol_native: "L",
    symbol: "HNL",
    code: "HNL",
    name_plural: "Honduran lempiras",
    rounding: 0,
    decimal_digits: 2
  },
  IQD: {
    name: "Iraqi Dinar",
    symbol_native: "\u062F.\u0639.\u200F",
    symbol: "IQD",
    code: "IQD",
    name_plural: "Iraqi dinars",
    rounding: 0,
    decimal_digits: 0
  },
  IRR: {
    name: "Iranian Rial",
    symbol_native: "\uFDFC",
    symbol: "IRR",
    code: "IRR",
    name_plural: "Iranian rials",
    rounding: 0,
    decimal_digits: 0
  },
  JMD: {
    name: "Jamaican Dollar",
    symbol_native: "$",
    symbol: "J$",
    code: "JMD",
    name_plural: "Jamaican dollars",
    rounding: 0,
    decimal_digits: 2
  },
  JOD: {
    name: "Jordanian Dinar",
    symbol_native: "\u062F.\u0623.\u200F",
    symbol: "JD",
    code: "JOD",
    name_plural: "Jordanian dinars",
    rounding: 0,
    decimal_digits: 3
  },
  KES: {
    name: "Kenyan Shilling",
    symbol_native: "Ksh",
    symbol: "Ksh",
    code: "KES",
    name_plural: "Kenyan shillings",
    rounding: 0,
    decimal_digits: 2
  },
  KHR: {
    name: "Cambodian Riel",
    symbol_native: "\u17DB",
    symbol: "KHR",
    code: "KHR",
    name_plural: "Cambodian riels",
    rounding: 0,
    decimal_digits: 2
  },
  KMF: {
    name: "Comorian Franc",
    symbol_native: "FC",
    symbol: "CF",
    code: "KMF",
    name_plural: "Comorian francs",
    rounding: 0,
    decimal_digits: 0
  },
  KWD: {
    name: "Kuwaiti Dinar",
    symbol_native: "\u062F.\u0643.\u200F",
    symbol: "KD",
    code: "KWD",
    name_plural: "Kuwaiti dinars",
    rounding: 0,
    decimal_digits: 3
  },
  KZT: {
    name: "Kazakhstani Tenge",
    symbol_native: "\u0442\u04A3\u0433.",
    symbol: "KZT",
    code: "KZT",
    name_plural: "Kazakhstani tenges",
    rounding: 0,
    decimal_digits: 2
  },
  LBP: {
    name: "Lebanese Pound",
    symbol_native: "\u0644.\u0644.\u200F",
    symbol: "LB\xA3",
    code: "LBP",
    name_plural: "Lebanese pounds",
    rounding: 0,
    decimal_digits: 0
  },
  LKR: {
    name: "Sri Lankan Rupee",
    symbol_native: "SL Re",
    symbol: "SLRs",
    code: "LKR",
    name_plural: "Sri Lankan rupees",
    rounding: 0,
    decimal_digits: 2
  },
  LYD: {
    name: "Libyan Dinar",
    symbol_native: "\u062F.\u0644.\u200F",
    symbol: "LD",
    code: "LYD",
    name_plural: "Libyan dinars",
    rounding: 0,
    decimal_digits: 3
  },
  MDL: {
    name: "Moldovan Leu",
    symbol_native: "MDL",
    symbol: "MDL",
    code: "MDL",
    name_plural: "Moldovan lei",
    rounding: 0,
    decimal_digits: 2
  },
  MGA: {
    name: "Malagasy Ariary",
    symbol_native: "MGA",
    symbol: "MGA",
    code: "MGA",
    name_plural: "Malagasy Ariaries",
    rounding: 0,
    decimal_digits: 0
  },
  MMK: {
    name: "Myanmar Kyat",
    symbol_native: "K",
    symbol: "MMK",
    code: "MMK",
    name_plural: "Myanma kyats",
    rounding: 0,
    decimal_digits: 0
  },
  MOP: {
    name: "Macanese Pataca",
    symbol_native: "MOP$",
    symbol: "MOP$",
    code: "MOP",
    name_plural: "Macanese patacas",
    rounding: 0,
    decimal_digits: 2
  },
  MRU: {
    name: "Mauritanian Ouguiya",
    symbol_native: "\u0623.\u0645.",
    symbol: "MRU",
    code: "MRU",
    name_plural: "Mauritanian ouguiyas",
    rounding: 0,
    decimal_digits: 2
  },
  MUR: {
    name: "Mauritian Rupee",
    symbol_native: "MURs",
    symbol: "MURs",
    code: "MUR",
    name_plural: "Mauritian rupees",
    rounding: 0,
    decimal_digits: 0
  },
  MZN: {
    name: "Mozambican Metical",
    symbol_native: "MTn",
    symbol: "MTn",
    code: "MZN",
    name_plural: "Mozambican meticals",
    rounding: 0,
    decimal_digits: 2
  },
  NAD: {
    name: "Namibian Dollar",
    symbol_native: "N$",
    symbol: "N$",
    code: "NAD",
    name_plural: "Namibian dollars",
    rounding: 0,
    decimal_digits: 2
  },
  NGN: {
    name: "Nigerian Naira",
    symbol_native: "\u20A6",
    symbol: "\u20A6",
    code: "NGN",
    name_plural: "Nigerian nairas",
    rounding: 0,
    decimal_digits: 2
  },
  NIO: {
    name: "Nicaraguan C\xF3rdoba",
    symbol_native: "C$",
    symbol: "C$",
    code: "NIO",
    name_plural: "Nicaraguan c\xF3rdobas",
    rounding: 0,
    decimal_digits: 2
  },
  NPR: {
    name: "Nepalese Rupee",
    symbol_native: "\u0928\u0947\u0930\u0942",
    symbol: "NPRs",
    code: "NPR",
    name_plural: "Nepalese rupees",
    rounding: 0,
    decimal_digits: 2
  },
  OMR: {
    name: "Omani Rial",
    symbol_native: "\u0631.\u0639.\u200F",
    symbol: "OMR",
    code: "OMR",
    name_plural: "Omani rials",
    rounding: 0,
    decimal_digits: 3
  },
  PAB: {
    name: "Panamanian Balboa",
    symbol_native: "B/.",
    symbol: "B/.",
    code: "PAB",
    name_plural: "Panamanian balboas",
    rounding: 0,
    decimal_digits: 2
  },
  PEN: {
    name: "Peruvian Sol",
    symbol_native: "S/.",
    symbol: "S/.",
    code: "PEN",
    name_plural: "Peruvian nuevos soles",
    rounding: 0,
    decimal_digits: 2
  },
  PKR: {
    name: "Pakistani Rupee",
    symbol_native: "\u20A8",
    symbol: "PKRs",
    code: "PKR",
    name_plural: "Pakistani rupees",
    rounding: 0,
    decimal_digits: 0
  },
  PYG: {
    name: "Paraguayan Guarani",
    symbol_native: "\u20B2",
    symbol: "\u20B2",
    code: "PYG",
    name_plural: "Paraguayan guaranis",
    rounding: 0,
    decimal_digits: 0
  },
  QAR: {
    name: "Qatari Rial",
    symbol_native: "\u0631.\u0642.\u200F",
    symbol: "QR",
    code: "QAR",
    name_plural: "Qatari rials",
    rounding: 0,
    decimal_digits: 2
  },
  RSD: {
    name: "Serbian Dinar",
    symbol_native: "\u0434\u0438\u043D.",
    symbol: "din.",
    code: "RSD",
    name_plural: "Serbian dinars",
    rounding: 0,
    decimal_digits: 0
  },
  RUB: {
    name: "Russian Ruble",
    symbol_native: "\u20BD.",
    symbol: "RUB",
    code: "RUB",
    name_plural: "Russian rubles",
    rounding: 0,
    decimal_digits: 2
  },
  RWF: {
    name: "Rwandan Franc",
    symbol_native: "FR",
    symbol: "RWF",
    code: "RWF",
    name_plural: "Rwandan francs",
    rounding: 0,
    decimal_digits: 0
  },
  SAR: {
    name: "Saudi Riyal",
    symbol_native: "\u0631.\u0633.\u200F",
    symbol: "SR",
    code: "SAR",
    name_plural: "Saudi riyals",
    rounding: 0,
    decimal_digits: 2
  },
  SDG: {
    name: "Sudanese Pound",
    symbol_native: "SDG",
    symbol: "SDG",
    code: "SDG",
    name_plural: "Sudanese pounds",
    rounding: 0,
    decimal_digits: 2
  },
  SOS: {
    name: "Somali Shilling",
    symbol_native: "Ssh",
    symbol: "Ssh",
    code: "SOS",
    name_plural: "Somali shillings",
    rounding: 0,
    decimal_digits: 0
  },
  SYP: {
    name: "Syrian Pound",
    symbol_native: "\u0644.\u0633.\u200F",
    symbol: "SY\xA3",
    code: "SYP",
    name_plural: "Syrian pounds",
    rounding: 0,
    decimal_digits: 0
  },
  TND: {
    name: "Tunisian Dinar",
    symbol_native: "\u062F.\u062A.\u200F",
    symbol: "DT",
    code: "TND",
    name_plural: "Tunisian dinars",
    rounding: 0,
    decimal_digits: 3
  },
  TOP: {
    name: "Tongan Pa\u02BBanga",
    symbol_native: "T$",
    symbol: "T$",
    code: "TOP",
    name_plural: "Tongan pa\u02BBanga",
    rounding: 0,
    decimal_digits: 2
  },
  TTD: {
    name: "Trinidad & Tobago Dollar",
    symbol_native: "$",
    symbol: "TT$",
    code: "TTD",
    name_plural: "Trinidad and Tobago dollars",
    rounding: 0,
    decimal_digits: 2
  },
  TWD: {
    name: "New Taiwan Dollar",
    symbol_native: "NT$",
    symbol: "NT$",
    code: "TWD",
    name_plural: "New Taiwan dollars",
    rounding: 0,
    decimal_digits: 2
  },
  TZS: {
    name: "Tanzanian Shilling",
    symbol_native: "TSh",
    symbol: "TSh",
    code: "TZS",
    name_plural: "Tanzanian shillings",
    rounding: 0,
    decimal_digits: 0
  },
  UAH: {
    name: "Ukrainian Hryvnia",
    symbol_native: "\u20B4",
    symbol: "\u20B4",
    code: "UAH",
    name_plural: "Ukrainian hryvnias",
    rounding: 0,
    decimal_digits: 2
  },
  UGX: {
    name: "Ugandan Shilling",
    symbol_native: "USh",
    symbol: "USh",
    code: "UGX",
    name_plural: "Ugandan shillings",
    rounding: 0,
    decimal_digits: 0
  },
  UYU: {
    name: "Uruguayan Peso",
    symbol_native: "$",
    symbol: "$U",
    code: "UYU",
    name_plural: "Uruguayan pesos",
    rounding: 0,
    decimal_digits: 2
  },
  UZS: {
    name: "Uzbekistani Som",
    symbol_native: "UZS",
    symbol: "UZS",
    code: "UZS",
    name_plural: "Uzbekistan som",
    rounding: 0,
    decimal_digits: 0
  },
  XAF: {
    name: "Central African CFA Franc",
    symbol_native: "FCFA",
    symbol: "FCFA",
    code: "XAF",
    name_plural: "CFA francs BEAC",
    rounding: 0,
    decimal_digits: 0
  },
  XOF: {
    name: "West African CFA Franc",
    symbol_native: "CFA",
    symbol: "CFA",
    code: "XOF",
    name_plural: "CFA francs BCEAO",
    rounding: 0,
    decimal_digits: 0
  },
  YER: {
    name: "Yemeni Rial",
    symbol_native: "\u0631.\u064A.\u200F",
    symbol: "YR",
    code: "YER",
    name_plural: "Yemeni rials",
    rounding: 0,
    decimal_digits: 0
  }
};

// src/lib/currency.ts
var supportedCurrencyCodes = Object.keys(currency_data_default);
function customCurrency(name, symbol = "") {
  return {
    name,
    symbol_native: symbol,
    symbol,
    code: "",
    name_plural: name,
    rounding: 0,
    decimal_digits: 2
  };
}
function localizedName(code, uiLocale, fallback) {
  var _a;
  if (!uiLocale) return fallback;
  try {
    return (_a = new Intl.DisplayNames([uiLocale], { type: "currency" }).of(code)) != null ? _a : fallback;
  } catch (e) {
    return fallback;
  }
}
function isSupportedCurrencyCode(code) {
  return Object.hasOwn(currency_data_default, code);
}
function getCurrency(currencyCode, uiLocale, customChoice = "Custom") {
  if (!currencyCode || !isSupportedCurrencyCode(currencyCode)) return customCurrency(customChoice);
  const data = currency_data_default[currencyCode];
  return __spreadProps(__spreadValues({}, data), { name: localizedName(currencyCode, uiLocale, data.name) });
}

// src/lib/validation/friendly-input.ts
var isObject3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var absent2 = (value) => value === void 0 || value === null;
var DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;
function parseStrictDecimal(text, digits) {
  const match = DECIMAL.exec(text);
  if (!match) return { ok: false, error: "invalid" };
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > digits) return { ok: false, error: "tooManyDecimals" };
  const units = Number(whole + fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(units)) return { ok: false, error: "tooLarge" };
  return { ok: true, units: sign ? -units : units };
}
function digitsOf(code) {
  return getCurrency(code).decimal_digits;
}
function list(values) {
  return values.length ? values.join(", ") : "(none)";
}
var Resolver = class {
  constructor(directory) {
    __publicField(this, "directory", directory);
    __publicField(this, "errors", {});
  }
  fail(path, code, message) {
    var _a, _b;
    (_b = (_a = this.errors)[path]) != null ? _b : _a[path] = { code, message };
  }
  /** A participant's id from an id or an exact name; undefined (and an error) when unknown. */
  participant(path, value) {
    let reference = value;
    if (isObject3(value)) {
      if (typeof value.id === "string" && absent2(value.name)) reference = value.id;
      else if (typeof value.name === "string" && absent2(value.id)) reference = value.name;
      else {
        this.fail(path, "invalid", 'Give a participant as an id or a name, or {"id"} or {"name"}.');
        return void 0;
      }
    }
    if (typeof reference !== "string" || reference === "") return void 0;
    const { participants } = this.directory;
    const byId = participants.find((p) => p.id === reference);
    if (byId) return byId.id;
    const byName = participants.filter((p) => p.name === reference);
    if (byName.length === 1) return byName[0].id;
    this.fail(
      path,
      byName.length > 1 ? "ambiguous" : "invalid",
      byName.length > 1 ? `Several participants are called "${reference}"; use an id.` : `Unknown participant "${reference}". Valid: ${list(participants.map((p) => p.name))}.`
    );
    return void 0;
  }
  category(value) {
    var _a;
    if (typeof value !== "string" || value === "") return void 0;
    const { categories } = this.directory;
    const found = (_a = categories.find((c) => c.id === value)) != null ? _a : categories.find((c) => c.key === value);
    if (found) return found.id;
    this.fail(
      "category",
      "invalid",
      `Unknown category "${value}". Use an id or a key such as ${categories.slice(0, 3).map((c) => c.key).join(", ")}.`
    );
    return void 0;
  }
  decimal(path, value, digits, code, label) {
    if (typeof value !== "string") {
      this.fail(path, "invalid", `${label} must be a string such as "12.30", not a number.`);
      return void 0;
    }
    const parsed = parseStrictDecimal(value, digits);
    if (parsed.ok) return parsed.units;
    this.fail(
      path,
      parsed.error === "tooManyDecimals" ? "tooManyDecimals" : "invalid",
      parsed.error === "tooManyDecimals" ? `${label} has more than ${digits} decimals${code ? ` for ${code}` : ""}.` : `${label} "${value}" is not a plain decimal like "12.30": no thousands separators, spaces or exponents.`
    );
    return void 0;
  }
};
var SPLIT_KEYS = {
  EVENLY: null,
  BY_SHARES: "shares",
  BY_PERCENTAGE: "percentages",
  BY_AMOUNT: "amounts"
};
function resolveSplit(r, split, out, groupDigits) {
  if (!isObject3(split)) return r.fail("split", "invalid", "split must be an object with a mode.");
  const mode = split.mode;
  if (typeof mode !== "string" || !SPLIT_MODES.includes(mode)) {
    return r.fail("split.mode", "invalid", `mode must be one of ${SPLIT_MODES.join(", ")}.`);
  }
  const splitMode = mode;
  const own = splitMode === "EVENLY" ? "participants" : SPLIT_KEYS[splitMode];
  for (const key of Object.keys(split)) {
    if (key !== "mode" && key !== own) {
      r.fail(
        `split.${key}`,
        "invalid",
        `${key} does not belong to a ${splitMode} split; use ${own}.`
      );
    }
  }
  const rows = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (path, reference, weight) => {
    const id = r.participant(path, reference);
    if (id === void 0 || weight === void 0) return;
    if (seen.has(id)) return r.fail(path, "duplicate", "This participant is listed twice.");
    seen.add(id);
    rows.push({ participant: id, shares: weight });
  };
  if (splitMode === "EVENLY") {
    const names = split.participants;
    if (!Array.isArray(names) || names.length === 0) {
      return r.fail("split.participants", "invalid", "participants must be a non-empty list.");
    }
    names.forEach((name, i) => add(`split.participants.${i}`, name, EVEN_SHARE));
  } else {
    const map = split[own];
    if (!isObject3(map) || Object.keys(map).length === 0) {
      return r.fail(`split.${own}`, "invalid", `${own} must map participants to values.`);
    }
    for (const [name, value] of Object.entries(map)) {
      const path = `split.${own}.${name}`;
      let weight;
      if (splitMode === "BY_SHARES") {
        if (typeof value === "number" && Number.isInteger(value)) weight = value * EVEN_SHARE;
        else if (typeof value === "string") {
          weight = r.decimal(path, value, SHARE_SCALE_DIGITS, "", "The share count");
        } else r.fail(path, "invalid", "A share count is a whole number or a decimal string.");
      } else if (splitMode === "BY_PERCENTAGE") {
        weight = r.decimal(path, value, SHARE_SCALE_DIGITS, "", "The percentage");
      } else {
        weight = r.decimal(path, value, groupDigits, r.directory.currencyCode, "The amount");
        if (weight !== void 0 && weight < 0) {
          r.fail(path, "invalid", "A split amount cannot be negative.");
          weight = void 0;
        }
      }
      add(path, name, weight);
    }
  }
  out.splitMode = splitMode;
  out.paidFor = rows;
}
function resolveFriendlyBody(body, directory) {
  const r = new Resolver(directory);
  const out = __spreadValues({}, body);
  const groupDigits = digitsOf(directory.currencyCode);
  if ("paidBy" in body && !absent2(body.paidBy)) {
    const id = r.participant("paidBy", body.paidBy);
    if (id !== void 0) out.paidBy = id;
  }
  if ("category" in body && typeof body.category === "string" && body.category !== "") {
    const id = r.category(body.category);
    if (id !== void 0) out.category = id;
  }
  if (!absent2(body.amountDecimal)) {
    const units = r.decimal(
      "amountDecimal",
      body.amountDecimal,
      groupDigits,
      directory.currencyCode,
      "amountDecimal"
    );
    if (units !== void 0) {
      if (!absent2(body.amount) && body.amount !== units) {
        r.fail(
          "amountDecimal",
          "mismatch",
          `amountDecimal is ${units} minor units but amount is ${String(body.amount)}.`
        );
      } else out.amount = units;
    }
  }
  delete out.amountDecimal;
  if (!absent2(body.originalAmountDecimal)) {
    const code = typeof body.originalCurrency === "string" ? body.originalCurrency : "";
    if (code === "") {
      r.fail(
        "originalAmountDecimal",
        "originalCurrencyRequired",
        "originalAmountDecimal needs originalCurrency."
      );
    } else {
      const units = r.decimal(
        "originalAmountDecimal",
        body.originalAmountDecimal,
        digitsOf(code),
        code,
        "originalAmountDecimal"
      );
      if (units !== void 0) {
        if (!absent2(body.originalAmount) && body.originalAmount !== units) {
          r.fail(
            "originalAmountDecimal",
            "mismatch",
            `originalAmountDecimal is ${units} minor units but originalAmount is ${String(body.originalAmount)}.`
          );
        } else out.originalAmount = units;
      }
    }
  }
  delete out.originalAmountDecimal;
  if (Array.isArray(body.paidFor)) {
    out.paidFor = body.paidFor.map((row, i) => {
      if (!isObject3(row)) return row;
      const id = r.participant(`paidFor.${i}.participant`, row.participant);
      return id === void 0 ? row : __spreadProps(__spreadValues({}, row), { participant: id });
    });
  }
  if (!absent2(body.split)) {
    if (!absent2(body.paidFor) || !absent2(body.splitMode)) {
      r.fail("split", "conflictsWithRaw", "Use split or paidFor with splitMode, not both.");
    } else resolveSplit(r, body.split, out, groupDigits);
  }
  delete out.split;
  return Object.keys(r.errors).length ? { body: null, errors: r.errors } : { body: out, errors: null };
}
