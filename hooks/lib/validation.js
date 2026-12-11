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

// src/lib/validation/index.ts
var index_exports = {};
__export(index_exports, {
  EXTERNAL_ID_MAX: () => EXTERNAL_ID_MAX,
  EXTERNAL_SOURCE_MAX: () => EXTERNAL_SOURCE_MAX,
  GROUP_PARTICIPANTS: () => GROUP_PARTICIPANTS,
  MAX_AMOUNT_MINOR: () => MAX_AMOUNT_MINOR,
  PARTICIPANT_NAME: () => PARTICIPANT_NAME,
  parseExternalText: () => parseExternalText,
  textLength: () => textLength,
  validateCreateGroup: () => validateCreateGroup,
  validateExpenseInput: () => validateExpenseInput,
  validateJoinGroup: () => validateJoinGroup,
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
var EVEN_SHARE = 100;
var PERCENT_TOTAL = 1e4;
var RECORD_ID_MAX = 15;
function textLength(value) {
  let n = 0;
  for (const _ of value) n++;
  return n;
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
  const { value, errors } = validateGroupBody(body, false);
  if (errors) return { value: null, errors };
  const _a = value, { me: _me } = _a, rest = __objRest(_a, ["me"]);
  return { value: rest, errors: null };
}

// src/lib/validation/invite-input.ts
function validateJoinGroup(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { value: null, errors: { "": "invalid" } };
  }
  const { participantId, newParticipantName } = body;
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
  if (!typeError && participantId === void 0 === (newParticipantName === void 0)) {
    errors[""] = "chooseParticipant";
  }
  if (Object.keys(errors).length) return { value: null, errors };
  return participantId !== void 0 ? { value: { participantId, newParticipantName: null }, errors: null } : { value: { participantId: null, newParticipantName: name }, errors: null };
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
var DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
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
  if (body.expenseDate !== void 0) {
    if (typeof body.expenseDate !== "string") typeError("expenseDate");
    else if (!DATE_PATTERN.test(body.expenseDate)) fail("expenseDate", "invalidDate");
    else expenseDate = body.expenseDate;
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
    const list = body.paidFor;
    let rowTypeError = false;
    list.forEach((item, i) => {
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
    if (list.length < EXPENSE_PAID_FOR.min) fail("paidFor", "paidForMin1");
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
      if (!RECURRENCE_RULES.includes(rule)) typeError("recurrence.rule");
      else if (rule !== "NONE") recurrence = { rule };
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
