// Generated from src/lib/validation/index.ts by `npm run build:hooks`. Do not edit.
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

// src/lib/validation/index.ts
var index_exports = {};
__export(index_exports, {
  GROUP_PARTICIPANTS: () => GROUP_PARTICIPANTS,
  PARTICIPANT_NAME: () => PARTICIPANT_NAME,
  textLength: () => textLength,
  validateCreateGroup: () => validateCreateGroup,
  validateJoinGroup: () => validateJoinGroup
});
module.exports = __toCommonJS(index_exports);

// src/lib/rules.ts
var GROUP_NAME = { min: 2, max: 50 };
var GROUP_INFORMATION_MAX = 1e4;
var GROUP_CURRENCY = { min: 1, max: 5 };
var CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
var PARTICIPANT_NAME = { min: 2, max: 50 };
var GROUP_PARTICIPANTS = { min: 1, max: 100 };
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
function validateCreateGroup(body) {
  if (!isObject(body)) return { value: null, errors: { "": "invalid" } };
  const errors = {};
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
      participants.push({ name: participantName });
    });
  }
  if (participantsChecked && !Object.values(errors).includes("invalid")) {
    const seen = /* @__PURE__ */ new Set();
    participants.forEach(({ name: participantName }, i) => {
      var _a, _b;
      const key = participantName.toLowerCase();
      if (seen.has(key)) (_b = errors[_a = `participants.${i}.name`]) != null ? _b : errors[_a] = "duplicateParticipantName";
      seen.add(key);
    });
  }
  let me = null;
  if (body.me !== void 0 && body.me !== null) {
    const isIndex = typeof body.me === "number" && Number.isInteger(body.me) && body.me >= 0;
    if (!isIndex) errors.me = "invalid";
    else if (participantsChecked && body.me >= body.participants.length) {
      errors.me = "invalid";
    } else me = body.me;
  }
  if (Object.keys(errors).length) return { value: null, errors };
  return { value: { name, information, currency, currencyCode, participants, me }, errors: null };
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
