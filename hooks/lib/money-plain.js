// Generated from src/lib/money-plain.ts by `npm run build:hooks`. Do not edit.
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

// src/lib/money-plain.ts
var money_plain_exports = {};
__export(money_plain_exports, {
  FALLBACK_FORMAT_LOCALE: () => FALLBACK_FORMAT_LOCALE,
  formatMoneyPlain: () => formatMoneyPlain,
  moneyLocaleData: () => moneyLocaleData,
  resolveFormatLocale: () => resolveFormatLocale
});
module.exports = __toCommonJS(money_plain_exports);
var REFERENCE_CURRENCY = "EUR";
var FALLBACK_FORMAT_LOCALE = "en-US";
var NUMBER_PARTS = /* @__PURE__ */ new Set(["integer", "group", "decimal", "fraction"]);
function templateOf(parts) {
  let template = "";
  let currency = "";
  for (const part of parts) {
    if (NUMBER_PARTS.has(part.type)) {
      if (!template.endsWith("#")) template += "#";
    } else if (part.type === "currency") {
      template += "\xA4";
      currency = part.value;
    } else {
      template += part.value;
    }
  }
  return { template, currency };
}
function currencyParts(locale, code, display, value) {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    currencyDisplay: display
  }).formatToParts(value);
}
function localeFormat(locale) {
  var _a, _b, _c, _d, _e;
  const templates = (display) => [
    templateOf(currencyParts(locale, REFERENCE_CURRENCY, display, 12345675e-1)).template,
    templateOf(currencyParts(locale, REFERENCE_CURRENCY, display, -12345675e-1)).template
  ];
  const parts = currencyParts(locale, REFERENCE_CURRENCY, "code", 12345678905e-1);
  const groups = parts.filter((p) => p.type === "integer").map((p) => p.value.length);
  const number = new Intl.NumberFormat(locale);
  const zero = number.format(0);
  const format = {
    symbol: templates("symbol"),
    code: templates("code"),
    decimal: (_b = (_a = parts.find((p) => p.type === "decimal")) == null ? void 0 : _a.value) != null ? _b : ".",
    group: (_d = (_c = parts.find((p) => p.type === "group")) == null ? void 0 : _c.value) != null ? _d : "",
    sizes: [groups[groups.length - 1], (_e = groups[groups.length - 2]) != null ? _e : groups[groups.length - 1]],
    minGroup: currencyParts(locale, REFERENCE_CURRENCY, "code", 1234).some(
      (p) => p.type === "group"
    ) ? 1 : 2
  };
  if (zero !== "0") {
    format.digits = Array.from({ length: 10 }, (_, d) => number.format(d)).join("");
  }
  return format;
}
function symbolEntry(locale, code, base) {
  const positive = templateOf(currencyParts(locale, code, "symbol", 12345675e-1));
  const negative = templateOf(currencyParts(locale, code, "symbol", -12345675e-1));
  if (positive.template === base.symbol[0] && negative.template === base.symbol[1]) {
    return positive.currency;
  }
  return [positive.currency, positive.template, negative.template];
}
function moneyLocaleData(locales, codes) {
  var _a;
  const data = { locales: {}, symbols: {} };
  for (const locale of locales) data.locales[locale] = localeFormat(locale);
  for (const code of codes) {
    const entries = locales.map((locale) => symbolEntry(locale, code, data.locales[locale]));
    const counts = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      const key = JSON.stringify(entry);
      counts.set(key, ((_a = counts.get(key)) != null ? _a : 0) + 1);
    }
    const common = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const symbols = { "*": JSON.parse(common) };
    locales.forEach((locale, i) => {
      if (JSON.stringify(entries[i]) !== common) symbols[locale] = entries[i];
    });
    data.symbols[code] = symbols;
  }
  return data;
}
function resolveFormatLocale(data, tag, fallback = "") {
  var _a, _b;
  const wanted = (tag || fallback).toLowerCase();
  const language = wanted.split("-")[0];
  const known = Object.keys(data.locales);
  return (_b = (_a = known.find((l) => l.toLowerCase() === wanted)) != null ? _a : known.find((l) => l.toLowerCase().split("-")[0] === language)) != null ? _b : FALLBACK_FORMAT_LOCALE;
}
function groupDigits(integer, format) {
  if (!format.group || integer.length < format.sizes[0] + format.minGroup) return integer;
  const groups = [integer.slice(-format.sizes[0])];
  let rest = integer.slice(0, -format.sizes[0]);
  while (rest.length > format.sizes[1]) {
    groups.unshift(rest.slice(-format.sizes[1]));
    rest = rest.slice(0, -format.sizes[1]);
  }
  if (rest) groups.unshift(rest);
  return groups.join(format.group);
}
function formatMoneyPlain(data, amount, currency, formatLocale, display = "symbol") {
  var _a, _b;
  const format = (_a = data.locales[formatLocale]) != null ? _a : data.locales[FALLBACK_FORMAT_LOCALE];
  const custom = currency.code === "";
  const negative = amount < 0;
  const index = negative ? 1 : 0;
  let symbol;
  let template;
  if (!custom && display === "code") {
    symbol = currency.code;
    template = format.code[index];
  } else {
    const symbols = data.symbols[custom ? REFERENCE_CURRENCY : currency.code];
    const entry = symbols ? (_b = symbols[formatLocale]) != null ? _b : symbols["*"] : currency.symbol;
    symbol = typeof entry === "string" ? entry : entry[0];
    template = typeof entry === "string" ? format.symbol[index] : entry[index + 1];
    if (custom) symbol = currency.symbol;
  }
  const digits = currency.decimal_digits;
  const text = String(Math.abs(amount)).padStart(digits + 1, "0");
  const integer = text.slice(0, text.length - digits);
  const fraction = digits > 0 ? format.decimal + text.slice(text.length - digits) : "";
  let number = groupDigits(integer, format) + fraction;
  if (format.digits) {
    const native = format.digits;
    number = number.replace(/[0-9]/g, (d) => native[Number(d)]);
  }
  return template.replace("#", () => number).replace("\xA4", () => symbol);
}
