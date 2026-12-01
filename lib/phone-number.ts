import { parsePhoneNumberFromString } from "libphonenumber-js/max";

const formattingCharacters = /^[+\d\s()./-]+$/;

export function normalizeE164Number(input: unknown): string {
  const raw = String(input ?? "").trim();
  if (!raw || !formattingCharacters.test(raw)) return "";

  const compact = raw.replace(/[^\d+]/g, "");
  if (!compact || (compact.match(/\+/g) || []).length > 1 || (compact.includes("+") && !compact.startsWith("+"))) return "";

  let number = compact;
  let defaultCountry: "AE" | "PK" | undefined;
  if (number.startsWith("00")) number = `+${number.slice(2)}`;
  else if (!number.startsWith("+") && number.startsWith("0")) {
    if (/^05\d{8}$/.test(number)) defaultCountry = "AE";
    else if (/^03\d{9}$/.test(number)) defaultCountry = "PK";
    else return "";
  } else if (!number.startsWith("+")) {
    number = `+${number}`;
  }

  const parsed = defaultCountry
    ? parsePhoneNumberFromString(number, { defaultCountry, extract: false })
    : parsePhoneNumberFromString(number, { extract: false });
  return parsed?.isValid() && !parsed.ext ? parsed.number : "";
}

export function maskE164Number(number: string): string {
  const parsed = parsePhoneNumberFromString(number);
  return parsed ? `+${parsed.countryCallingCode}[redacted]` : "[redacted]";
}
