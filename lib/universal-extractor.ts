import { lookup } from "node:dns/promises";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { isIP } from "node:net";
import { v2 as cloudinary } from "cloudinary";

/**
 * The scraping route deliberately keeps authentication and streaming concerns out
 * of this module.  This makes the extraction pipeline reusable and, importantly,
 * makes every URL (including a redirect or a discovered link) pass the same SSRF
 * checks.
 */
export type ResourceType = "html" | "json" | "pdf" | "xml" | "csv" | "text" | "unknown";
export type RecordType = "contact" | "business" | "property" | "car" | "product" | "service" | "classified" | "person" | "organization" | "directory-entry" | "generic";

export type GenericRecord = {
  type: RecordType;
  title?: string | null;
  name?: string | null;
  description?: string | null;
  price?: string | number | null;
  address?: string | null;
  phone?: string | null;
  phoneOriginal?: string | null;
  email?: string | null;
  image?: string | null;
  sourceUrl: string;
  detailUrl?: string | null;
  data: Record<string, unknown>;
};

export type ScrapedLead = { fullName: string; email: string; fax: string; phone: string; tel: string; address: string; country: string; sourceUrl?: string; detailUrl?: string; sellerProfileUrl?: string };
type ScraperPageSummary = { url: string; title: string; phase: "authentication" | "discovery" | "extraction"; visibleText: string; controls: Array<{ id: string; role: string; label: string; kind?: string }>; fields: Array<{ id: string; label: string; type: string; autocomplete?: string }> };
export type CrawlError = { url: string; status?: number; error: string };
export type ExtractionStats = { pagesVisited: number; detailPagesVisited: number; listingsFound: number; contacts: number; records: number; failedPages: number; links: number; emails: number; phones: number; textChars: number };
export type WebsiteAuthentication = {
  enabled: boolean;
  mode?: "auto" | "page" | "modal";
  loginUrl?: string;
  username?: string;
  password?: string;
  selectors?: { openLogin?: string; authMethodSelector?: string; username?: string; password?: string; submit?: string; authSuccess?: string };
};
export type ContactName = { fullName: string; firstName: string; lastName: string };

/** Site-specific selectors are deliberately small, stable attributes only. User
 * supplied advanced selectors always win over these defaults. */
function knownAuthenticationSelectors(targetUrl: string): NonNullable<WebsiteAuthentication["selectors"]> {
  try {
    const hostname = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, "");
    if (hostname === "gumtree.com" || hostname.endsWith(".gumtree.com")) {
      return {
        // Gumtree's Login label is a nested span; the stable button attribute
        // makes the modal opener unambiguous even when the page has other text.
        openLogin: "button[data-q='hm-login']",
        authMethodSelector: "button:has-text('Continue with email'), [role='button']:has-text('Continue with email')",
        username: "input[type='email'], input[name*='email' i], input[autocomplete='email']",
        password: "input[type='password'], input[name*='password' i], input[autocomplete='current-password']",
      };
    }
    if (hostname === "craigslist.org" || hostname.endsWith(".craigslist.org")) {
      return {
        // Craigslist calls the identity value an email "handle" and renders it
        // as a text field. It is not a generic site search field.
        username: "#inputEmailHandle, input[name='inputEmailHandle'], input[name*='handle' i], input[id*='handle' i]",
        password: "#inputPassword, input[name='inputPassword'], input[type='password']",
      };
    }
  } catch { /* The regular generic selectors remain available for malformed URLs. */ }
  return {};
}

export interface ExtractorConfig {
  maxDepth: number;
  maxPages: number;
  maxDetailPages: number;
  concurrency: number;
  timeoutMs: number;
  followDetailPages: boolean;
  followPagination: boolean;
  maxPaginationPages: number;
  renderJavascript: "auto" | "always" | "never";
  extractContacts: boolean;
  extractListings: boolean;
  contactRequiresPhone: boolean;
  sameDomainOnly: boolean;
  allowSubdomains: boolean;
  defaultCountry: string;
  /** Enables the Playwright listing workflow. JSON, CSV and PDF still use their existing paths. */
  browserAutomation: boolean;
  /** Maximum number of phone-ready contacts returned by a browser website job. */
  maxContacts: number;
  /** Credentials live only for the current request and are never included in a result. */
  authentication?: WebsiteAuthentication;
  signal?: AbortSignal;
  requestOtp?: (url: string, kind?: "code" | "link") => Promise<string>;
  onPreview?: (preview: { url: string; image: string; capturedAt: string }) => void;
}

export const defaultExtractorConfig: ExtractorConfig = {
  maxDepth: 2,
  maxPages: 1_000,
  maxDetailPages: 5_000,
  concurrency: 5,
  timeoutMs: 15_000,
  followDetailPages: true,
  followPagination: true,
  maxPaginationPages: 1_000,
  renderJavascript: "auto",
  extractContacts: true,
  extractListings: true,
  contactRequiresPhone: true,
  sameDomainOnly: true,
  allowSubdomains: true,
  defaultCountry: "GB",
  browserAutomation: false,
  maxContacts: 5_000,
};

export type ListingLocation = { displayLocation: string; latitude: number; longitude: number; accuracy?: "website" | "address" | "area" };
export type ExtractionProgress = { stage: string; progress?: number; stats: ExtractionStats; type?: "progress" | "listing_location" | "listing_record"; location?: ListingLocation; record?: GenericRecord };
export type ExtractionResult = {
  sourceUrl: string;
  title: string;
  fetchedAt: string;
  statusCode: number;
  contentType: string;
  resourceType: ResourceType;
  stats: ExtractionStats;
  /** Legacy aliases keep controller exports and lead assignment backwards compatible. */
  metrics: { records: number; links: number; contacts: number; emails: number; phones: number; textChars: number };
  records: GenericRecord[];
  leads: ScrapedLead[];
  errors: CrawlError[];
  stopped?: boolean;
};

type LinkCandidate = { url: string; anchorText: string; parentContext: string; score: number; kind: "detail" | "pagination" | "other" };
type ParsedPage = { title: string; records: GenericRecord[]; links: LinkCandidate[]; textChars: number; resourceType: ResourceType };
type FetchedResource = { content: Uint8Array; url: string; statusCode: number; contentType: string; resourceType: ResourceType };
type CrawlTask = { url: string; depth: number; kind: "root" | "detail" | "pagination" };

const maxHtmlBodyBytes = 2 * 1024 * 1024;
const maxDocumentBodyBytes = 15 * 1024 * 1024;
const maxRecords = 25_000;
// Turbopack resolves a normal ESM import of pdf-parse using its browser export,
// which makes pdf.js look for pdf.worker.mjs under .next. The CJS condition is
// the package's Node build and uses the in-process worker correctly.
const nodeRequire = createRequire(`${process.cwd()}/package.json`);

function installPdfNodeGlobals() {
  // Node 20 does not expose these browser geometry constructors. pdf.js uses
  // them even for text-only parsing, while @napi-rs/canvas supplies compatible
  // implementations in the pdf-parse dependency tree.
  const canvas = nodeRequire("@napi-rs/canvas") as Record<string, unknown>;
  const globals = globalThis as typeof globalThis & Record<string, unknown>;
  ["DOMMatrix", "DOMPoint", "DOMRect", "ImageData", "Path2D"].forEach(name => {
    if (globals[name] === undefined && canvas[name] !== undefined) globals[name] = canvas[name];
  });
}

async function launchAutomationBrowser(): Promise<import("playwright").Browser> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const [{ chromium: playwrightChromium }, chromiumModule] = await Promise.all([
      import("playwright-core"),
      import("@sparticuz/chromium"),
    ]);
    const serverlessChromium = chromiumModule.default;
    serverlessChromium.setGraphicsMode = false;
    return playwrightChromium.launch({
      args: [...serverlessChromium.args, "--disable-dev-shm-usage"],
      executablePath: await serverlessChromium.executablePath(),
      headless: true,
    }) as Promise<import("playwright").Browser>;
  }
  const { chromium } = await import("playwright");
  return chromium.launch({ headless: true });
}
const trackerParameters = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "mc_cid", "mc_eid"]);
const ignoredEmailAddresses = new Set(["example@example.com", "test@test.com", "name@email.com"]);
const ignoredLinkWords = /\b(?:login|log in|sign in|register|privacy|terms|cookie|cookies|advertis(?:e|ing)|share|facebook|twitter|instagram|linkedin|youtube|help|accessibility|careers?)\b/i;
const detailWords = /\b(?:view|details?|more information|profile|listing|property|vehicle|car|product|item|business|company|seller|dealer|agent|landlord|contact|read more)\b/i;
const paginationWords = /^(?:next|previous|prev|\d+|page\s*\d+|more results|load more)$/i;
const fieldAliases: Record<string, string[]> = {
  title: ["title", "headline", "label", "listingtitle", "productname"],
  name: ["name", "fullname", "full_name", "businessname", "companyname", "contactname", "personname"],
  description: ["description", "summary", "excerpt", "details"],
  price: ["price", "rent", "amount", "cost", "saleprice"],
  address: ["address", "streetaddress", "location", "postcode", "postaladdress"],
  phone: ["phone", "phonenumber", "telephone", "telephonenumber", "tel", "mobile", "mobilenumber"],
  email: ["email", "emailaddress", "e_mail"],
  image: ["image", "imageurl", "photo", "thumbnail", "logo"],
  url: ["url", "link", "permalink", "detailurl", "profileurl"],
  year: ["year", "registrationyear"],
  mileage: ["mileage", "miles", "odometer"],
  bedrooms: ["bedrooms", "beds", "numberofrooms"],
};

function compact(value: string, max = 1_000) {
  const clean = decodeEntities(value).replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function decodeEntities(value: string) {
  const named: Record<string, string> = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"', ndash: "–", mdash: "—", hellip: "…", copy: "©", reg: "®", pound: "£" };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] !== "#") return named[code.toLowerCase()] ?? entity;
    const hex = code[1]?.toLowerCase() === "x";
    const parsed = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : entity;
  });
}

function htmlText(value: string) {
  return compact(value.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<\/?(?:p|div|h[1-6]|li|br|tr|section|article|header|footer|dd|dt)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "), 100_000);
}

function attribute(attributes: string, name: string) {
  const match = attributes.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return decodeEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

function normalizedKey(key: string) { return key.replace(/[^a-z0-9]/gi, "").toLowerCase(); }
function stringValue(value: unknown, max = 600) { return typeof value === "string" || typeof value === "number" ? compact(String(value), max) : ""; }
function valueByAlias(object: Record<string, unknown>, alias: keyof typeof fieldAliases) {
  const names = new Set(fieldAliases[alias].map(normalizedKey));
  const found = Object.entries(object).find(([key]) => names.has(normalizedKey(key)))?.[1];
  return stringValue(found);
}

export function normalizeUrl(input: string) {
  const url = new URL(input);
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
  [...url.searchParams.keys()].forEach(key => { if (trackerParameters.has(key.toLowerCase())) url.searchParams.delete(key); });
  url.searchParams.sort();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}

export function detectResourceType(contentType: string | null | undefined, content: Uint8Array, sourceUrl: string): ResourceType {
  const header = (contentType ?? "").toLowerCase();
  const prefix = new TextDecoder().decode(content.slice(0, 600)).trimStart().toLowerCase();
  const path = new URL(sourceUrl).pathname.toLowerCase();
  if (header.includes("pdf") || String.fromCharCode(...content.slice(0, 5)) === "%PDF-") return "pdf";
  if (header.includes("json") || /^[\[{]/.test(prefix)) return "json";
  if (header.includes("csv") || path.endsWith(".csv")) return "csv";
  if (header.includes("xml") || path.endsWith(".xml") || /^<\?xml\b|^<rss\b|^<feed\b/i.test(prefix)) return "xml";
  if (header.includes("html") || header.includes("xhtml") || /<!doctype\s+html|<html\b|<body\b/i.test(prefix)) return "html";
  if (header.startsWith("text/") || /\.(?:txt|md|log|docx?)$/i.test(path)) return "text";
  return "unknown";
}

function countryPrefix(country: string) {
  const prefixes: Record<string, string> = { GB: "+44", UK: "+44", PK: "+92", US: "+1", CA: "+1", AU: "+61", NZ: "+64", IN: "+91", AE: "+971", SA: "+966", DE: "+49", FR: "+33", IT: "+39", ES: "+34", NL: "+31", IE: "+353", ZA: "+27" };
  return prefixes[country.toUpperCase()] ?? "";
}

export function isMaskedPhone(value: string) {
  const compactValue = value.replace(/[\s().-]/g, "");
  return /(?:[xX*]|(?:\u2022|\u25cf)){1,}/.test(compactValue) && /\d/.test(compactValue);
}

function likelyPhoneDigits(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return false;
  if (/^(?:19|20)\d{2}$/.test(digits) || /^(?:\d{1,3}[,.])?\d{3,}$/.test(value.trim()) && !/[+()\s.-]/.test(value)) return false;
  return true;
}

export function normalizePhone(value: string, defaultCountry = "GB") {
  const original = compact(value, 80);
  if (isMaskedPhone(original)) return null;
  if (!likelyPhoneDigits(original)) return null;
  let digits = original.replace(/\D/g, "");
  let phone: string;
  if (original.trim().startsWith("+")) {
    // +44 (0)20 7946 0958 contains a domestic trunk zero which is not E.164.
    if (/^\+\d{1,3}\s*\(0\)/.test(original)) digits = digits.replace(/^(\d{1,3})0/, "$1");
    phone = `+${digits}`;
  } else if (digits.startsWith("00")) phone = `+${digits.slice(2)}`;
  else {
    const prefix = countryPrefix(defaultCountry);
    if (!prefix) phone = original;
    else {
      const countryDigits = prefix.slice(1);
      phone = digits.startsWith(countryDigits) ? `+${digits}` : `${prefix}${digits.replace(/^0+/, "")}`;
    }
  }
  return likelyPhoneDigits(phone) ? { phone, phoneOriginal: original } : null;
}

export function isValidPhone(value: string, defaultCountry = "GB") {
  return Boolean(normalizePhone(value, defaultCountry));
}

export function extractPhones(text: string, defaultCountry = "GB") {
  const pattern = /(?:\+\d[\d().\s-]{5,}\d|00\d[\d().\s-]{5,}\d|\b0\d{2,5}\b[ .-]*\d(?:[\d .-]*\d){4,})/g;
  const unique = new Map<string, { phone: string; phoneOriginal: string }>();
  for (const match of text.matchAll(pattern)) {
    const normalized = normalizePhone(match[0], defaultCountry);
    if (normalized) unique.set(normalized.phone, normalized);
  }
  return [...unique.values()];
}

export function extractEmails(text: string) {
  const pattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi;
  return [...new Set((text.match(pattern) ?? []).map(email => email.toLowerCase()).filter(email => !ignoredEmailAddresses.has(email)))];
}

const nameNoise = /\b(?:buy\s*(?:&|and)\s*sell|for sale|find\s+(?:property|cars?|motorhomes?|homes?|vehicles?)|cars?\s*(?:&|and)\s*vehicles?|motorhomes?|second\s*hand|preloved|search\s*results?|listings?|home|price|description|phone|number|message|vehicle|listing|posted|location|report|favo(?:u)?rite|active|today|email|verified|contact seller|seller details|advertiser|seller|member|profile|view|call)\b/i;
const nameLabel = /\b(?:contact|seller|advertiser|posted\s+by|listed\s+by|owner)\s*[:\-]?\s*/i;

/** Converts a real-looking seller name into the API shape without inventing a surname. */
export function parsePersonName(value: string): ContactName | null {
  const clean = compact(value, 140).replace(nameLabel, "").replace(/^[^\p{L}]+/u, "").replace(/\s+/g, " ").trim();
  if (!clean || clean.length > 90 || nameNoise.test(clean)) return null;
  const words = clean.match(/[\p{L}][\p{L}'-]*/gu) ?? [];
  if (!words.length || words.length > 4) return null;
  // Names can be lower case on marketplace profiles; retain the supplied spelling.
  if (words.some(word => word.length === 1 && !/^[A-Za-z]$/.test(word))) return null;
  const fullName = words.join(" ");
  if (fullName.length < 2 || /^\d/.test(fullName)) return null;
  return { fullName, firstName: words[0] ?? "", lastName: words.slice(1).join(" ") };
}

/** Scores seller-area strings rather than confusing the listing H1 with a person. */
export function extractSellerName(candidates: Array<string | { text: string; weight?: number }>): ContactName | null {
  const ranked: Array<{ name: ContactName; score: number }> = [];
  candidates.forEach(candidate => {
    const text = typeof candidate === "string" ? candidate : candidate.text;
    const weight = typeof candidate === "string" ? 0 : candidate.weight ?? 0;
    const compactText = compact(text, 700);
    const labelled = compactText.match(/(?:contact|seller|advertiser|posted\s+by|listed\s+by|owner)\s*[:\-]?\s*([^\n|\u00b7]{2,80})/i)?.[1];
    const lines = [labelled, ...compactText.split(/[\n|\u00b7]/)].filter((line): line is string => Boolean(line));
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      // Profile cards frequently append status text ("Ghost Active today"). Try
      // the leading name as a separate candidate before rejecting the whole line.
      const leading = trimmed.match(/^([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*){0,3})/u)?.[1];
      const beforeStatus = trimmed.split(/\b(?:active|online|verified|member|joined|posting)\b/i)[0]?.trim();
      [trimmed, leading, beforeStatus].filter((item): item is string => Boolean(item)).forEach((item, itemIndex) => {
        const name = parsePersonName(item);
        if (!name) return;
        const looksLabelled = Boolean(labelled && item === labelled) || nameLabel.test(compactText);
        const titleCase = name.fullName.split(" ").every(word => /^[A-Z\p{Lu}]/u.test(word));
        ranked.push({ name, score: weight + (looksLabelled ? 30 : 0) + (index === 0 ? 8 : 0) + (itemIndex ? 2 : 0) + (titleCase ? 3 : 0) - name.fullName.length / 100 });
      });
    });
  });
  ranked.sort((left, right) => right.score - left.score || left.name.fullName.length - right.name.fullName.length);
  return ranked[0]?.name ?? null;
}

type NetworkContactData = { phones: Array<{ phone: string; phoneOriginal: string }>; emails: string[]; names: string[] };

/** Searches only browser responses already produced by a normal page interaction. */
export function extractContactFromNetworkPayload(payload: unknown, defaultCountry = "GB"): NetworkContactData {
  const phones = new Map<string, { phone: string; phoneOriginal: string }>();
  const emails = new Set<string>();
  const names = new Set<string>();
  const phoneKey = /(?:phone|telephone|mobile|contact(?:number)?|sellerphone)/i;
  const emailKey = /e_?mail/i;
  const nameKey = /(?:seller|advertiser|contact|owner|full_?name|name)/i;
  const seen = new Set<unknown>();
  const visit = (value: unknown, key = "") => {
    if (value === null || value === undefined) return;
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value);
      if (phoneKey.test(key) || /[+()\d][\d\s().-]{6,}\d/.test(text)) extractPhones(text, defaultCountry).forEach(phone => phones.set(phone.phone, phone));
      if (emailKey.test(key) || text.includes("@")) extractEmails(text).forEach(email => emails.add(email));
      if (nameKey.test(key) && text.length <= 120) names.add(text);
      return;
    }
    if (typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) value.slice(0, 200).forEach(item => visit(item, key));
    else Object.entries(value as Record<string, unknown>).slice(0, 200).forEach(([childKey, item]) => visit(item, childKey));
  };
  visit(payload);
  return { phones: [...phones.values()], emails: [...emails], names: [...names] };
}

export function scoreCandidateLink({ url, anchorText, parentContext, currentPageType }: { url: string; anchorText: string; parentContext: string; currentPageType?: string }) {
  const combined = `${url} ${anchorText} ${parentContext} ${currentPageType ?? ""}`.toLowerCase();
  if (/^(?:javascript|data|file|mailto|tel):/i.test(url) || ignoredLinkWords.test(combined)) return -100;
  let score = 0;
  if (detailWords.test(combined)) score += 5;
  if (/\/(?:[^/?#]+[-_])?(?:\d{2,}|[a-z]+-[a-z0-9-]{3,})(?:[/?#]|$)/i.test(new URL(url).pathname)) score += 3;
  if (/(?:card|listing|result|product|vehicle|property|item|entry|article)/i.test(parentContext)) score += 3;
  if (paginationWords.test(anchorText.trim()) || /[?&](?:page|p|offset)=\d+|\/page\/\d+/i.test(url)) score += 1;
  if (/\b(?:home|about|menu|search|filter|sort|category)\b/i.test(combined)) score -= 3;
  return score;
}

function pageTypeFromText(text: string): RecordType {
  if (/\b(?:bedroom|bathroom|pcm|property|flat|apartment|house|tenure|estate agent)\b/i.test(text)) return "property";
  if (/\b(?:mileage|vehicle|car|engine|mot|registration|transmission)\b/i.test(text)) return "car";
  if (/\b(?:product|sku|add to basket|in stock|shopping)\b/i.test(text)) return "product";
  if (/\b(?:directory|business|company|opening hours|local business)\b/i.test(text)) return "business";
  if (/\b(?:service|appointment|quote)\b/i.test(text)) return "service";
  if (/\b(?:classified|for sale|wanted)\b/i.test(text)) return "classified";
  return "generic";
}

export function classifyRecordType(inferredType: RecordType, phone: string | null | undefined): RecordType {
  return phone ? "contact" : inferredType;
}

function firstMatch(text: string, expression: RegExp) { return compact(text.match(expression)?.[1] ?? "", 500); }
function priceFromText(text: string) { return firstMatch(text, /((?:£|\$|€|PKR\s?|AED\s?)\s?[\d,]+(?:\.\d{2})?(?:\s*(?:pcm|pw|per month|ono))?)/i); }
function labelValue(text: string, labels: string[]) {
  const label = labels.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return firstMatch(text, new RegExp(`(?:${label})\\s*[:\\-]\\s*([^|\\n]{2,180})`, "i"));
}

function absoluteUrl(value: string, sourceUrl: string) {
  try {
    const parsed = new URL(value, sourceUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? normalizeUrl(parsed.toString()) : "";
  } catch { return ""; }
}

function schemaType(value: unknown): RecordType {
  const types = (Array.isArray(value) ? value : [value]).map(item => String(item).toLowerCase()).join(" ");
  if (/vehicle|car|motorcycle/.test(types)) return "car";
  if (/residence|apartment|house|realestate|real estate|accommodation/.test(types)) return "property";
  if (/product|offer/.test(types)) return "product";
  if (/localbusiness|organization|corporation/.test(types)) return "business";
  if (/person/.test(types)) return "person";
  if (/service/.test(types)) return "service";
  return "generic";
}

function addressFromValue(value: unknown) {
  if (typeof value === "string") return compact(value, 500);
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const object = value as Record<string, unknown>;
  return ["streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"].map(key => stringValue(object[key], 120)).filter(Boolean).join(", ");
}

function primitiveData(object: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  Object.entries(object).forEach(([key, value]) => {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") data[key] = value;
    else if (key === "address") data[key] = addressFromValue(value);
  });
  return data;
}

function makeRecord(input: { sourceUrl: string; detailUrl?: string; text?: string; object?: Record<string, unknown>; type?: RecordType; defaultCountry: string; data?: Record<string, unknown> }): GenericRecord | null {
  const object = input.object ?? {};
  const text = input.text ?? "";
  const nestedAddress = object.address ?? object.location;
  const title = valueByAlias(object, "title") || firstMatch(text, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || "";
  const name = valueByAlias(object, "name") || "";
  const description = valueByAlias(object, "description") || "";
  const price = valueByAlias(object, "price") || priceFromText(htmlText(text));
  const address = addressFromValue(nestedAddress) || valueByAlias(object, "address") || labelValue(htmlText(text), ["address", "location"]);
  const email = valueByAlias(object, "email").toLowerCase() || extractEmails(htmlText(text))[0] || "";
  const phoneValue = valueByAlias(object, "phone");
  const phone = normalizePhone(phoneValue, input.defaultCountry) ?? extractPhones(htmlText(text), input.defaultCountry)[0] ?? null;
  const image = valueByAlias(object, "image");
  const inferred = input.type ?? schemaType(object["@type"]) ?? pageTypeFromText(`${title} ${name} ${description} ${text}`);
  const type = classifyRecordType(inferred, phone?.phone);
  const record: GenericRecord = {
    type,
    title: title || null,
    name: name || null,
    description: description || null,
    price: price || null,
    address: address || null,
    phone: phone?.phone ?? null,
    phoneOriginal: phone?.phoneOriginal ?? null,
    email: ignoredEmailAddresses.has(email) ? null : email || null,
    image: image || null,
    sourceUrl: input.sourceUrl,
    detailUrl: input.detailUrl || null,
    data: { ...primitiveData(object), ...input.data },
  };
  // A generic page heading alone is not a useful entity. Cards, schema objects,
  // and pages with a contact/listing signal are allowed through.
  if (!record.title && !record.name && !record.phone && !record.email && !record.price && !record.address) return null;
  return record;
}

function parseJsonScripts(html: string) {
  const values: unknown[] = [];
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const type = attribute(script[1], "type").toLowerCase();
    const id = attribute(script[1], "id").toLowerCase();
    if (type !== "application/ld+json" && type !== "application/json" && id !== "__next_data__") continue;
    try { values.push(JSON.parse(decodeEntities(script[2]).trim())); } catch { /* Public pages often contain malformed analytics JSON. */ }
  }
  return values;
}

export function findRecordArrays(value: unknown, path = "response") {
  const results: { path: string; items: Record<string, unknown>[]; score: number }[] = [];
  const visit = (current: unknown, currentPath: string) => {
    if (Array.isArray(current)) {
      const items = current.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item));
      if (items.length) {
        const keys = new Set(items.flatMap(item => Object.keys(item).map(normalizedKey)));
        const meaningful = ["name", "title", "phone", "email", "price", "address", "url", "id"].filter(key => [...keys].some(item => item.includes(key))).length;
        results.push({ path: currentPath, items, score: items.length * 2 + meaningful * 12 + Math.min(keys.size, 12) });
      }
      current.forEach((item, index) => visit(item, `${currentPath}[${index}]`));
    } else if (current && typeof current === "object") Object.entries(current as Record<string, unknown>).forEach(([key, item]) => visit(item, currentPath ? `${currentPath}.${key}` : key));
  };
  visit(value, path);
  return results.sort((left, right) => right.score - left.score);
}

function recordsFromJson(value: unknown, sourceUrl: string, config: ExtractorConfig) {
  const records: GenericRecord[] = [];
  const paths = findRecordArrays(value);
  const add = (record: GenericRecord | null) => { if (record && records.length < maxRecords) records.push(record); };
  paths.slice(0, 12).forEach(candidate => candidate.items.forEach((item, index) => {
    const target = absoluteUrl(valueByAlias(item, "url"), sourceUrl);
    add(makeRecord({ sourceUrl, detailUrl: target || undefined, object: item, type: schemaType(item["@type"]), defaultCountry: config.defaultCountry, data: { jsonPath: `${candidate.path}[${index}]` } }));
  }));
  if (!records.length && value && typeof value === "object" && !Array.isArray(value)) add(makeRecord({ sourceUrl, object: value as Record<string, unknown>, defaultCountry: config.defaultCountry }));
  return records;
}

function htmlLinks(html: string, sourceUrl: string, pageType: string) {
  const candidates: LinkCandidate[] = [];
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attribute(match[1], "href");
    const url = absoluteUrl(href, sourceUrl);
    if (!url) continue;
    const anchorText = compact(htmlText(match[2]), 180);
    const at = match.index ?? 0;
    const parentContext = compact(html.slice(Math.max(0, at - 750), Math.min(html.length, at + match[0].length + 750)), 1_600);
    const score = scoreCandidateLink({ url, anchorText, parentContext, currentPageType: pageType });
    const kind: LinkCandidate["kind"] = paginationWords.test(anchorText) || /[?&](?:page|p|offset)=\d+|\/page\/\d+/i.test(url) ? "pagination" : score >= 4 ? "detail" : "other";
    candidates.push({ url, anchorText, parentContext, score, kind });
  }
  const unique = new Map<string, LinkCandidate>();
  candidates.forEach(candidate => { const existing = unique.get(candidate.url); if (!existing || candidate.score > existing.score) unique.set(candidate.url, candidate); });
  return [...unique.values()].sort((left, right) => right.score - left.score);
}

function recordsFromHtml(html: string, sourceUrl: string, config: ExtractorConfig) {
  const text = htmlText(html);
  const pageType = pageTypeFromText(text);
  const links = htmlLinks(html, sourceUrl, pageType);
  const records: GenericRecord[] = [];
  const add = (record: GenericRecord | null) => { if (record && records.length < maxRecords) records.push(record); };
  const schemas = parseJsonScripts(html);
  schemas.forEach(schema => recordsFromJson(schema, sourceUrl, config).forEach(record => add(record)));

  // Listing cards vary enormously, but relevant anchors reliably give us a local
  // text window. It captures card data without treating global navigation as data.
  links.filter(link => link.kind === "detail" && link.score >= 4).slice(0, config.maxDetailPages * 2).forEach(link => {
    const title = link.anchorText || firstMatch(link.parentContext, /<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i);
    add(makeRecord({ sourceUrl, detailUrl: link.url, text: link.parentContext, type: pageType, defaultCountry: config.defaultCountry, data: { anchorText: link.anchorText, candidateScore: link.score, cardTitle: title || undefined } }));
    const last = records.at(-1);
    if (last && !last.title && title) last.title = title;
  });

  if (!records.length) {
    const title = compact(htmlText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""), 180);
    const root = makeRecord({ sourceUrl, text: html, type: pageType, defaultCountry: config.defaultCountry, data: { pageTitle: title } });
    if (root) { if (!root.title) root.title = title || null; add(root); }
  }

  // Tel links are reliable contact signals even on a sparse page.
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attribute(match[1], "href");
    if (!href.toLowerCase().startsWith("tel:")) continue;
    const phone = normalizePhone(href.slice(4).replace(/[?;].*$/, ""), config.defaultCountry);
    if (!phone) continue;
    add({ type: "contact", name: compact(htmlText(match[2]), 180) || null, title: null, description: null, price: null, address: null, phone: phone.phone, phoneOriginal: phone.phoneOriginal, email: null, image: null, sourceUrl, detailUrl: null, data: { source: "tel-link" } });
  }
  return { records, links, textChars: text.length };
}

function parseCsvLine(line: string) {
  const values: string[] = []; let value = ""; let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"') { value += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { values.push(value.trim()); value = ""; }
    else value += char;
  }
  values.push(value.trim());
  return values;
}

function recordsFromCsv(text: string, sourceUrl: string, config: ExtractorConfig) {
  const lines = text.replace(/\r/g, "").split("\n").filter(line => line.trim());
  const headers = parseCsvLine(lines[0] ?? "").map((header, index) => header || `column_${index + 1}`);
  return lines.slice(1, maxRecords + 1).map((line, index) => {
    const fields = parseCsvLine(line);
    const object = Object.fromEntries(headers.map((header, field) => [header, fields[field] ?? ""]));
    return makeRecord({ sourceUrl, object, defaultCountry: config.defaultCountry, data: { csvRow: index + 2 } });
  }).filter((record): record is GenericRecord => Boolean(record));
}

function recordsFromText(text: string, sourceUrl: string, config: ExtractorConfig, source: string) {
  const groups = text.replace(/\r/g, "").split(/\n\s*\n/).map(group => group.trim()).filter(Boolean);
  const records = groups.slice(0, maxRecords).map((group, index) => {
    const lines = group.split("\n").map(line => compact(line, 500)).filter(Boolean);
    const object: Record<string, unknown> = {};
    lines.forEach(line => {
      const field = line.match(/^([^:]{2,40}):\s*(.+)$/);
      if (field) object[field[1]] = field[2];
    });
    return makeRecord({ sourceUrl, text: group, object, defaultCountry: config.defaultCountry, data: { source, group: index + 1 } });
  }).filter((record): record is GenericRecord => Boolean(record));
  if (!records.length) {
    const phone = extractPhones(text, config.defaultCountry)[0];
    if (phone) records.push({ type: "contact", name: null, title: null, description: compact(text, 500), price: null, address: null, phone: phone.phone, phoneOriginal: phone.phoneOriginal, email: extractEmails(text)[0] ?? null, image: null, sourceUrl, detailUrl: null, data: { source } });
  }
  return records;
}

async function recordsFromPdf(content: Uint8Array, sourceUrl: string, config: ExtractorConfig) {
  installPdfNodeGlobals();
  const { PDFParse } = nodeRequire("pdf-parse") as { PDFParse: new (options: { data: Buffer }) => { getText: () => Promise<{ text: string }>; destroy: () => Promise<void> } };
  const parser = new PDFParse({ data: Buffer.from(content) });
  try {
    const result = await parser.getText();
    const text = result.text.trim();
    if (!text) throw new Error("This PDF does not contain selectable text. Upload an OCR-enabled PDF or use an authorised text export.");
    const records = text.split(/\f/).flatMap((page, pageIndex) => recordsFromText(page, sourceUrl, config, "pdf").map(record => ({ ...record, data: { ...record.data, page: pageIndex + 1 } })));
    return { title: compact(text.split(/\r?\n/).slice(0, 3).join(" · "), 180) || "PDF document", text, records };
  } finally { await parser.destroy(); }
}

async function recordsFromDocument(content: Uint8Array, sourceUrl: string, config: ExtractorConfig) {
  try {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer: Buffer.from(content) });
    return { title: "Document", text: result.value, records: recordsFromText(result.value, sourceUrl, config, "document") };
  } catch { throw new Error("The document could not be read. Text, CSV, XML, PDF and DOCX are supported when they contain readable text."); }
}

function xmlToRecords(text: string, sourceUrl: string, config: ExtractorConfig) {
  const entries = [...text.matchAll(/<(?:item|entry|record|listing|product|business|property|vehicle)\b[^>]*>([\s\S]*?)<\/(?:item|entry|record|listing|product|business|property|vehicle)>/gi)].map(match => match[1]);
  const records = entries.map((entry, index) => {
    const object: Record<string, unknown> = {};
    for (const tag of entry.matchAll(/<([\w:-]+)\b[^>]*>([^<]{1,1000})<\/\1>/g)) object[tag[1]] = decodeEntities(tag[2]);
    return makeRecord({ sourceUrl, object, text: entry, defaultCountry: config.defaultCountry, data: { xmlEntry: index + 1 } });
  }).filter((record): record is GenericRecord => Boolean(record));
  return records.length ? records : recordsFromText(text.replace(/<[^>]+>/g, "\n"), sourceUrl, config, "xml");
}

function isPrivateAddress(address: string) {
  const normalized = address.toLowerCase();
  const mappedIpv4 = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (mappedIpv4) return isPrivateAddress(mappedIpv4);
  if (isIP(normalized) === 6) return normalized === "::" || normalized === "::1" || normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd");
  const octets = normalized.split(".").map(Number);
  if (octets.length !== 4 || octets.some(number => !Number.isInteger(number) || number < 0 || number > 255)) return true;
  const [a, b, c] = octets;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0 && c === 113) || a >= 224;
}

export async function validatePublicUrl(input: string) {
  const url = new URL(input);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https URLs can be scraped.");
  if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed.");
  const hostname = url.hostname.toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname === "metadata.google.internal") throw new Error("Local and internal URLs cannot be scraped.");
  const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true, verbatim: true }).catch(() => { throw new Error("The website hostname could not be resolved."); });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error("Only publicly reachable website URLs can be scraped.");
  return new URL(normalizeUrl(url.toString()));
}

function sameAllowedDomain(target: string, root: string, config: ExtractorConfig) {
  const candidate = new URL(target).hostname.toLowerCase();
  const source = new URL(root).hostname.toLowerCase();
  if (!config.sameDomainOnly) return true;
  if (candidate === source) return true;
  return config.allowSubdomains && (candidate.endsWith(`.${source}`) || source.endsWith(`.${candidate}`));
}

async function readResponse(response: Response, resourceType: ResourceType) {
  const maxBytes = resourceType === "pdf" || resourceType === "text" ? maxDocumentBodyBytes : maxHtmlBodyBytes;
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error(`This response exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB extraction limit.`);
  if (!response.body) throw new Error("The website returned an empty response.");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let received = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    if (received > maxBytes) { await reader.cancel(); throw new Error(`This response exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB extraction limit.`); }
    chunks.push(value);
  }
  const content = new Uint8Array(received); let offset = 0;
  chunks.forEach(chunk => { content.set(chunk, offset); offset += chunk.byteLength; });
  return content;
}

async function fetchPublicResource(input: string, config: ExtractorConfig): Promise<FetchedResource> {
  let url = await validatePublicUrl(input);
  for (let redirect = 0; redirect <= 3; redirect += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    let response: Response;
    try { response = await fetch(url, { redirect: "manual", signal: controller.signal, headers: { Accept: "text/html,application/xhtml+xml,application/json,text/csv,text/xml,text/plain,application/pdf;q=0.9", "User-Agent": "MaxAI-Universal-Extractor/2.0" } }); }
    catch { throw new Error(`The website could not be reached within ${Math.round(config.timeoutMs / 1000)} seconds.`); }
    finally { clearTimeout(timeout); }
    if (response.status === 429 && redirect < 2) {
      await response.body?.cancel();
      const delay = Math.min(Math.max(Number(response.headers.get("retry-after") ?? "1"), 1), 5);
      await new Promise<void>(resolve => setTimeout(resolve, delay * 1000));
      continue;
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirect === 3) throw new Error("The website redirected too many times.");
      url = await validatePublicUrl(new URL(location, url).toString());
      continue;
    }
    if (response.status === 403) throw new Error("This website refused the extraction request (HTTP 403 Forbidden). Use its authorised public API or export.");
    if (!response.ok) throw new Error(`The website responded with HTTP ${response.status}.`);
    const contentType = response.headers.get("content-type") ?? "";
    const preliminary = detectResourceType(contentType, new Uint8Array(), url.toString());
    const content = await readResponse(response, preliminary);
    const resourceType = detectResourceType(contentType, content, url.toString());
    if (resourceType === "unknown") throw new Error("This URL returned an unsupported format. Public HTML, JSON, PDF, XML, CSV, text and DOCX resources are supported.");
    return { content, url: normalizeUrl(url.toString()), statusCode: response.status, contentType, resourceType };
  }
  throw new Error("Unable to follow this website URL.");
}

export function shouldUseBrowserFallback(html: string) {
  const text = htmlText(html);
  const scripts = (html.match(/<script\b/gi) ?? []).length;
  return text.length < 180 && scripts >= 2 || /(?:enable javascript|__next_data__|id="root"|id='root')/i.test(html) && text.length < 500;
}

type BrowserSurface = { title: string; bodyText: string; regions: string[]; telValues: string[]; mailValues: string[]; emailValues: string[]; nameHints: string[]; addressHints: string[]; attributeValues: string[]; locationHints: string[]; sellerProfileUrls: string[] };
type BrowserReveal = { clicked: boolean; label: string };
type BrowserListingOutcome = { record: GenericRecord; status: "success" | "no_phone" | "no_reveal_found" | "navigation_failed" | "timeout" | "blocked" | "captcha_required" | "parse_failed" };
type BrowserPagingAction = { href?: string; controlIndex?: number; label: string };

const browserClickableSelector = "button, a, [role='button'], input[type='button'], input[type='submit'], [onclick], [data-testid*='reveal' i], [data-testid*='phone' i], [data-testid*='contact' i]";
const revealWords = [
  /\b(?:show|view|reveal|unlock|click|tap)(?:\s+to)?\s+(?:the\s+)?(?:email|e-mail|phone|number|contact|details?)/i, /\breveal\b/i, /\bshow\s+(?:the\s+)?(?:phone|number|contact)/i, /\bview\s+(?:phone|number|contact|details?)/i,
  /\bcontact\s+(?:number|details?)/i, /\bcall\s+(?:seller|advertiser|owner)/i, /\breveal\s+contact/i, /\b(?:get|show|view)\s+(?:seller|advertiser|owner)?\s*(?:details?|phone|number)/i, /^(?:phone|contact|number|details?)$/i,
];
const unsafeClickWords = /\b(?:delete|remove|report|favo(?:u)?rite|make\s+offer|buy|checkout|payment|pay\s+now|send\s+(?:message|payment)|message|whatsapp|share)\b/i;
const captchaWords = /\b(?:captcha|recaptcha|hcaptcha|verify\s+(?:you(?:'| a)?re|that you are)\s+human|security\s+check)\b/i;
const mfaWords = /\b(?:two[\s-]?factor|2fa|mfa|one[\s-]?time\s+(?:code|password)|authenticator\s+app)\b/i;

function boundedTimeout(config: ExtractorConfig, maximum = 8_000) {
  return Math.max(1_000, Math.min(config.timeoutMs, maximum));
}

function resultTitleFromSurface(surface: BrowserSurface, fallbackUrl: string) {
  return surface.title || compact(new URL(fallbackUrl).pathname.replace(/[-_/]+/g, " "), 180) || new URL(fallbackUrl).hostname;
}

async function validateBrowserTarget(target: string, root: string, config: ExtractorConfig) {
  const safe = normalizeUrl((await validatePublicUrl(target)).toString());
  if (!sameAllowedDomain(safe, root, config)) throw new Error("The browser navigation left the allowed domain.");
  return safe;
}

async function browserGoto(page: import("playwright").Page, target: string, root: string, config: ExtractorConfig) {
  const safe = await validateBrowserTarget(target, root, config);
  const response = await page.goto(safe, { waitUntil: "domcontentloaded", timeout: config.timeoutMs });
  const finalUrl = await validateBrowserTarget(page.url(), root, config);
  return { url: finalUrl, status: response?.status() ?? 200, contentType: response?.headers()["content-type"] ?? "text/html" };
}

async function browserGotoExplicitAuthPage(page: import("playwright").Page, target: string, config: ExtractorConfig) {
  const safe = normalizeUrl((await validatePublicUrl(target)).toString());
  const response = await page.goto(safe, { waitUntil: "domcontentloaded", timeout: config.timeoutMs });
  const finalUrl = normalizeUrl((await validatePublicUrl(page.url())).toString());
  return { url: finalUrl, status: response?.status() ?? 200, contentType: response?.headers()["content-type"] ?? "text/html" };
}

async function firstVisibleLocator(page: import("playwright").Page, selectors: string[]) {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if (await locator.isVisible({ timeout: 0 }).catch(() => false)) return locator;
  }
  return null;
}

async function pageProtectionStatus(page: import("playwright").Page) {
  const text = await page.locator("body").innerText({ timeout: 1_500 }).catch(() => "");
  if (captchaWords.test(text)) return "captcha_required" as const;
  if (mfaWords.test(text)) return "mfa_required" as const;
  if (/\b(?:access denied|temporarily blocked|unusual traffic|too many requests)\b/i.test(text)) return "blocked" as const;
  return null;
}

async function authenticateWebsiteLegacy(page: import("playwright").Page, root: string, config: ExtractorConfig, emit: (stage: string) => void) {
  const auth = config.authentication;
  if (!auth?.enabled) return;
  if (!auth.username || !auth.password) throw new Error("Login required: provide both username/email and password for this job.");
  const loginUrl = auth.loginUrl || root;
  emit("[AUTH] Opening login page…");
  await browserGoto(page, loginUrl, root, config);
  const initialProtection = await pageProtectionStatus(page);
  if (initialProtection === "captcha_required") throw new Error("captcha_required: this login requires CAPTCHA and cannot be automated.");
  if (initialProtection === "mfa_required") throw new Error("mfa_required: this login requires MFA/2FA and cannot be automated.");

  const username = await firstVisibleLocator(page, [
    "input[type='email']", "input[name*='email' i]", "input[name*='username' i]", "input[name*='user' i]", "input[autocomplete='username']", "input[type='text']",
  ]);
  const password = await firstVisibleLocator(page, ["input[type='password']", "input[name*='password' i]", "input[autocomplete='current-password']"]);
  if (!username || !password) throw new Error("unsupported_auth: unable to find standard username and password fields.");
  await username.fill(auth.username);
  await password.fill(auth.password);

  let submit = await firstVisibleLocator(page, ["button[type='submit']", "input[type='submit']"]);
  if (!submit) {
    for (const label of [/^\s*(?:log\s*in|login|sign\s*in|continue|submit)\s*$/i, /(?:log\s*in|sign\s*in|continue)/i]) {
      const candidate = page.getByRole("button", { name: label }).first();
      if (await candidate.isVisible({ timeout: 700 }).catch(() => false)) { submit = candidate; break; }
    }
  }
  if (!submit) throw new Error("unsupported_auth: unable to find a standard login submit control.");
  const beforeUrl = page.url();
  emit("[AUTH] Signing in…");
  await submit.click({ timeout: boundedTimeout(config), noWaitAfter: true });
  await Promise.race([
    page.waitForURL(url => url.toString() !== beforeUrl, { timeout: boundedTimeout(config) }).catch(() => undefined),
    page.waitForFunction(() => !document.querySelector("input[type='password']"), undefined, { timeout: boundedTimeout(config) }).catch(() => undefined),
  ]);
  const protection = await pageProtectionStatus(page);
  if (protection === "captcha_required") throw new Error("captcha_required: the website requested CAPTCHA after login.");
  if (protection === "mfa_required") throw new Error("mfa_required: the website requires MFA/2FA after login.");
  if (protection === "blocked") throw new Error("blocked: the website blocked the normal login attempt.");
  const stillPassword = await page.locator("input[type='password']").first().isVisible({ timeout: 500 }).catch(() => false);
  const body = await page.locator("body").innerText({ timeout: 1_000 }).catch(() => "");
  if (stillPassword && /\b(?:invalid|incorrect|failed|wrong)\b.{0,80}\b(?:password|login|credentials?)\b|\b(?:password|login|credentials?)\b.{0,80}\b(?:invalid|incorrect|failed|wrong)\b/i.test(body)) throw new Error("login_failed: the website rejected the supplied credentials.");
  emit("[AUTH] Login successful");
}

type LoginScope = import("playwright").Page | import("playwright").Frame | import("playwright").Locator;
const loginOpenerWords = /\b(?:log\s*in|login|sign\s*in|account|my\s+account|member\s+login|customer\s+login)\b/i;
const unsafeAccountWords = /\b(?:log\s*out|logout|delete|remove|register|create\s+account|checkout|payment|report)\b/i;

function selectorList(...selectors: Array<string | undefined>) { return selectors.filter((value): value is string => Boolean(value?.trim())); }

async function firstVisibleIn(scope: LoginScope, selectors: string[]) {
  for (const selector of selectors) {
    const locator = scope.locator(selector).first();
    if (await locator.isVisible({ timeout: 0 }).catch(() => false)) return locator;
  }
  return null;
}

async function findVisibleLoginScope(page: import("playwright").Page, auth: WebsiteAuthentication): Promise<LoginScope | null> {
  const passwords = selectorList(auth.selectors?.password, "input[type='password']", "input[name*='password' i]", "input[autocomplete='current-password']");
  if (await firstVisibleIn(page, passwords)) return page;
  for (const selector of selectorList("[role='dialog']", "dialog", "[class*='modal' i]", "[class*='dialog' i]", "[class*='popup' i]", "[class*='overlay' i]", "[data-testid*='modal' i]", "[data-testid*='login' i]")) {
    const modal = page.locator(selector).first();
    if (await modal.isVisible({ timeout: 500 }).catch(() => false)) if (await firstVisibleIn(modal, passwords)) return modal;
  }
  const origin = new URL(page.url()).origin;
  for (const frame of page.frames()) {
    try { if (frame !== page.mainFrame() && new URL(frame.url()).origin === origin && await firstVisibleIn(frame, passwords)) return frame; } catch { /* Ignore cross-origin/blank auth frames. */ }
  }
  return null;
}

async function openLoginInterfaceLegacy(page: import("playwright").Page, auth: WebsiteAuthentication, config: ExtractorConfig, emit: (stage: string) => void) {
  const existing = await findVisibleLoginScope(page, auth); if (existing) return existing;
  const custom = auth.selectors?.openLogin ? page.locator(auth.selectors.openLogin).first() : null;
  if (custom && await custom.isVisible({ timeout: 500 }).catch(() => false)) await custom.click({ timeout: boundedTimeout(config), noWaitAfter: true }).catch(() => undefined);
  else {
    const controls = page.locator("button, a, [role='button']"); const count = Math.min(await controls.count(), 180);
    let best: { index: number; label: string; score: number } | null = null;
    for (let index = 0; index < count; index += 1) {
      const candidate = await controls.nth(index).evaluate(element => {
        const style = getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
        return { visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0, label: ((element as HTMLElement).innerText || element.textContent || element.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim() };
      }).catch(() => null);
      if (!candidate?.visible || unsafeAccountWords.test(candidate.label) || !loginOpenerWords.test(candidate.label)) continue;
      const score = /(?:log\s*in|sign\s*in|member|customer)/i.test(candidate.label) ? 20 : 8;
      if (!best || score > best.score) best = { index, label: candidate.label, score };
    }
    if (!best) return null;
    emit(`[AUTH] Opening ${best.label}`);
    await controls.nth(best.index).click({ timeout: boundedTimeout(config), noWaitAfter: true }).catch(() => undefined);
  }
  await page.waitForFunction(() => Boolean(document.querySelector("input[type='password']")), undefined, { timeout: boundedTimeout(config, 5_000) }).catch(() => undefined);
  const scope = await findVisibleLoginScope(page, auth); if (scope) emit("[AUTH] Login modal/interface detected");
  return scope;
}

async function openLoginInterface(page: import("playwright").Page, auth: WebsiteAuthentication, config: ExtractorConfig, emit: (stage: string) => void) {
  const visibleForm = await findVisibleLoginScope(page, auth);
  if (visibleForm) { emit("[AUTH] Visible sign-in form detected"); return visibleForm; }
  const controls = page.locator("button, a, [role='button'], [data-testid*='login' i], [data-testid*='account' i], [class*='login' i], [class*='signin' i], [class*='account' i]");
  const tried = new Set<string>();
  const attempts: Array<{ locator: import("playwright").Locator; label: string; score: number }> = [];
  const custom = auth.selectors?.openLogin ? page.locator(auth.selectors.openLogin).first() : null;
  if (custom && await custom.isVisible({ timeout: 500 }).catch(() => false)) attempts.push({ locator: custom, label: "custom sign-in control", score: 100 });
  const count = Math.min(await controls.count(), 240);
  for (let index = 0; index < count; index += 1) {
    const locator = controls.nth(index);
    const candidate = await locator.evaluate(element => {
      const style = getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
      const text = [(element as HTMLElement).innerText, element.textContent, element.getAttribute("aria-label"), element.getAttribute("title"), element.getAttribute("data-testid")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      return { visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0, enabled: !(element as HTMLButtonElement).disabled && element.getAttribute("aria-disabled") !== "true", text };
    }).catch(() => null);
    if (!candidate?.visible || !candidate.enabled || unsafeAccountWords.test(candidate.text) || !loginOpenerWords.test(candidate.text)) continue;
    attempts.push({ locator, label: candidate.text || "account control", score: /(?:log\s*in|sign\s*in|signin|customer|member|user\s+login)/i.test(candidate.text) ? 30 : 10 });
  }
  for (const attempt of attempts.sort((left, right) => right.score - left.score)) {
    const key = `${attempt.label}-${attempt.score}`; if (tried.has(key)) continue; tried.add(key);
    emit(`[AUTH] Checking ${attempt.label}`);
    await attempt.locator.click({ timeout: boundedTimeout(config), noWaitAfter: true }).catch(() => undefined);
    await page.waitForFunction(() => Boolean(document.querySelector("input[type='password'], input[autocomplete='current-password']")), undefined, { timeout: boundedTimeout(config, 2_500) }).catch(() => undefined);
    const scope = await findVisibleLoginScope(page, auth);
    if (scope) { emit("[AUTH] Login interface detected"); return scope; }
  }
  return null;
}

async function inferLoginUrl(page: import("playwright").Page, root: string, config: ExtractorConfig) {
  const links = await page.locator("a[href]").evaluateAll(nodes => nodes.slice(0, 300).map(node => ({ href: (node as HTMLAnchorElement).href, text: [node.textContent, node.getAttribute("aria-label"), node.getAttribute("title")].filter(Boolean).join(" ") })));
  const candidate = links.find(link => loginOpenerWords.test(link.text) && !unsafeAccountWords.test(link.text));
  if (!candidate) return "";
  try { return await validateBrowserTarget(candidate.href, root, config); } catch { return ""; }
}

async function submitLogin(scope: LoginScope, page: import("playwright").Page, auth: WebsiteAuthentication, config: ExtractorConfig, emit: (stage: string) => void) {
  const username = await firstVisibleIn(scope, selectorList(auth.selectors?.username, "input[type='email']", "input[name*='email' i]", "input[name*='username' i]", "input[name*='user' i]", "input[autocomplete='username']", "input[type='text']"));
  const password = await firstVisibleIn(scope, selectorList(auth.selectors?.password, "input[type='password']", "input[name*='password' i]", "input[autocomplete='current-password']"));
  if (!username || !password) throw new Error("unsupported_auth: unable to find standard username and password fields.");
  await username.fill(auth.username as string); await password.fill(auth.password as string);
  let submit = await firstVisibleIn(scope, selectorList(auth.selectors?.submit, "button[type='submit']", "input[type='submit']"));
  if (!submit) for (const name of [/^\s*(?:log\s*in|login|sign\s*in|continue|submit)\s*$/i, /(?:log\s*in|sign\s*in|continue)/i]) { const candidate = scope.getByRole("button", { name }).first(); if (await candidate.isVisible({ timeout: 500 }).catch(() => false)) { submit = candidate; break; } }
  if (!submit) throw new Error("unsupported_auth: unable to find a standard login submit control.");
  emit("[AUTH] Credentials submitted"); await submit.click({ timeout: boundedTimeout(config), noWaitAfter: true });
  await page.waitForFunction(() => !document.querySelector("input[type='password']"), undefined, { timeout: boundedTimeout(config) }).catch(() => undefined);
}

async function verifyAuthentication(page: import("playwright").Page, auth: WebsiteAuthentication) {
  const protection = await pageProtectionStatus(page); if (protection) throw new Error(`${protection}: authentication requires user interaction.`);
  if (auth.selectors?.authSuccess && await page.locator(auth.selectors.authSuccess).first().isVisible({ timeout: 700 }).catch(() => false)) return true;
  const text = await page.locator("body").innerText({ timeout: 1_000 }).catch(() => "");
  if (/\b(?:invalid|incorrect|failed|wrong)\b.{0,80}\b(?:password|login|credentials?)\b|\b(?:password|login|credentials?)\b.{0,80}\b(?:invalid|incorrect|failed|wrong)\b/i.test(text)) return false;
  if (await page.getByText(/\b(?:log\s*out|sign\s*out)\b/i).first().isVisible({ timeout: 500 }).catch(() => false)) return true;
  return !(await firstVisibleIn(page, selectorList(auth.selectors?.password, "input[type='password']", "input[name*='password' i]")));
}

export async function authenticateWebsite(page: import("playwright").Page, root: string, config: ExtractorConfig, emit: (stage: string) => void) {
  return authenticateWebsiteStateMachine(page, root, config, emit);
  /*
  const auth = config.authentication; if (!auth?.enabled) return;
  if (!auth.username || !auth.password) throw new Error("Login required: provide both username/email and password for this job.");
  const mode = auth.mode ?? "auto"; emit("[AUTH] Authentication required");
  await browserGoto(page, root, root, config);
  const alreadyAuthenticated = Boolean(
    auth.selectors?.authSuccess && await page.locator(auth.selectors.authSuccess).first().isVisible({ timeout: 500 }).catch(() => false)
    || await page.getByText(/\b(?:log\s*out|sign\s*out)\b/i).first().isVisible({ timeout: 500 }).catch(() => false)
    || await page.locator("[data-testid*='avatar' i], [data-testid*='profile' i], [class*='avatar' i], [class*='user-menu' i]").first().isVisible({ timeout: 500 }).catch(() => false),
  );
  if (alreadyAuthenticated) { emit("[AUTH] Authentication verified"); emit("[DISCOVERY] Target session restored"); return; }
  let scope: LoginScope | null = mode === "page" ? null : await openLoginInterface(page, auth, config, emit);
  let fallbackUrl = auth.loginUrl || "";
  if (!scope && mode === "auto" && !fallbackUrl) { emit("[AUTH] Checking fallback authentication methods"); fallbackUrl = await inferLoginUrl(page, root, config); }
  if (!scope && fallbackUrl) { emit("[AUTH] Login URL fallback"); await browserGoto(page, fallbackUrl, root, config); scope = await findVisibleLoginScope(page, auth) ?? await openLoginInterface(page, auth, config, emit); }
  if (!scope) throw new Error("unsupported_auth: sign-in interface could not be detected automatically.");
  await submitLogin(scope, page, auth, config, emit);
  if (!(await verifyAuthentication(page, auth))) throw new Error("login_failed: authentication could not be verified.");
  emit("[AUTH] Authentication successful"); emit("[AUTH] Returning to original target");
  await browserGoto(page, root, root, config);
  const targetProtection = await pageProtectionStatus(page); if (targetProtection) throw new Error(`${targetProtection}: authentication succeeded, but target page could not be reopened.`);
  emit("[AUTH] Target session restored");
  */
}

export type AuthState = "AUTH_TRIGGER" | "AUTH_MODAL_OPEN" | "AUTH_METHOD_SELECTION" | "AUTH_EMAIL_STEP" | "AUTH_PASSWORD_STEP" | "AUTH_SUBMIT" | "AUTH_VERIFY" | "AUTH_COMPLETE";
type MultiStepField = { locator: import("playwright").Locator; scope: LoginScope };
type MultiStepControl = { locator: import("playwright").Locator; scope: LoginScope; label: string; score: number };
type MultiStepSurface = { scopes: LoginScope[]; username: MultiStepField | null; password: MultiStepField | null; fingerprint: string };

const multiStepDialogSelectors = ["[role='dialog']", "dialog", "[class*='modal' i]", "[class*='dialog' i]", "[class*='popup' i]", "[class*='overlay' i]", "[data-testid*='modal' i]", "[data-testid*='login' i]"];
const multiStepUsernameSelectors = ["input[name='data[id]']", "input[type='email']", "input[name*='email' i]", "input[name*='username' i]", "input[name*='user' i]", "input[name*='handle' i]", "input[id*='handle' i]", "input[autocomplete='username']", "input[autocomplete='email']", "input[placeholder*='email' i]", "input[placeholder*='username' i]", "input[placeholder*='handle' i]", "input[placeholder*='login' i]"];
const multiStepPasswordSelectors = ["input[name='data[password]']", "input[type='password']", "input[name*='password' i]", "input[autocomplete='current-password']", "input[placeholder*='password' i]"];
const multiStepOAuth = /\b(?:google|apple|facebook|microsoft|linkedin|twitter|x(?:\.com)?|github|oauth|social\s+login)\b/i;
const multiStepFailure = /\b(?:invalid|incorrect|failed|wrong)\b.{0,80}\b(?:password|login|credentials?)\b|\b(?:password|login|credentials?)\b.{0,80}\b(?:invalid|incorrect|failed|wrong)\b/i;

/** Creates the deliberately small, redacted view used by the scraper-only AI.
 * Values are never read from inputs, so credentials and OTPs cannot leave the
 * browser context. Element ids are descriptive only; they are not selectors or
 * executable JavaScript. */
async function scraperPageSummary(page: import("playwright").Page, phase: ScraperPageSummary["phase"]): Promise<ScraperPageSummary> {
  return page.locator("body").evaluate((body, currentPhase) => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const clean = (value: string, limit: number) => value.replace(/\s+/g, " ").trim().slice(0, limit);
    const controls = Array.from(document.querySelectorAll("button, a, [role='button'], input[type='submit'], input[type='button']"))
      .filter(visible).slice(0, 80).map((element, index) => ({ id: `control:${index}`, role: element.getAttribute("role") || element.tagName.toLowerCase(), label: clean([(element as HTMLInputElement).value, (element as HTMLElement).innerText, element.textContent, element.getAttribute("aria-label"), element.getAttribute("title")].filter(Boolean).join(" "), 180), kind: element.getAttribute("type") || undefined }));
    const fields = Array.from(document.querySelectorAll("input, textarea, select")).filter(visible).slice(0, 40).map((element, index) => ({ id: `field:${index}`, label: clean([element.getAttribute("aria-label"), element.getAttribute("name"), element.getAttribute("placeholder"), element.getAttribute("autocomplete")].filter(Boolean).join(" "), 160), type: element.getAttribute("type") || element.tagName.toLowerCase(), autocomplete: element.getAttribute("autocomplete") || undefined }));
    return { url: location.href, title: document.title, phase: currentPhase, visibleText: clean((body as HTMLElement).innerText || "", 4_000), controls, fields };
  }, phase).catch(() => ({ url: page.url(), title: "", phase, visibleText: "", controls: [], fields: [] }));
}

async function consultScraperAi(page: import("playwright").Page, phase: ScraperPageSummary["phase"], emit: (stage: string) => void, config?: ExtractorConfig) {
  // Keep the optional service out of the deterministic test/runtime path. The
  // module is loaded only when its *separate* key is actually configured.
  if (!process.env.SCRAPER_GROQ_API_KEY?.trim()) return null;
  const { requestScraperDecision } = await import("./scraper-groq");
  const decision = await requestScraperDecision(await scraperPageSummary(page, phase));
  if (decision) emit(`[AI] ${decision.action}: ${decision.reason}`);
  // Playwright is the only executor. Even a schema-valid AI result is further
  // restricted to a visible, credential-flow control; destructive/account,
  // OAuth, CAPTCHA and arbitrary browser actions are never eligible.
  if (decision && phase === "authentication" && config) {
    if (decision.action === "wait") await page.waitForTimeout(300);
    const controlIndex = decision.target?.match(/^control:(\d+)$/)?.[1];
    const fieldIndex = decision.target?.match(/^field:(\d+)$/)?.[1];
    if ((decision.action === "click" || decision.action === "submit") && controlIndex) {
      const control = page.locator(browserClickableSelector).nth(Number(controlIndex));
      const label = await control.evaluate(element => [(element as HTMLInputElement).value, (element as HTMLElement).innerText, element.textContent, element.getAttribute("aria-label")].filter(Boolean).join(" ")).catch(() => "");
      if (/\b(?:login|log\s*in|sign\s*in|continue|next|verify|confirm|submit)\b/i.test(label) && !unsafeAccountWords.test(label) && !multiStepOAuth.test(label) && await control.isVisible().catch(() => false)) await control.click({ timeout: boundedTimeout(config, 2_500), noWaitAfter: true }).catch(() => undefined);
    }
    if (decision.action === "fill" && fieldIndex) {
      const value = decision.value_source === "admin_email" ? config.authentication?.username : decision.value_source === "admin_password" ? config.authentication?.password : undefined;
      const field = page.locator("input, textarea, select").nth(Number(fieldIndex));
      const type = await field.getAttribute("type").catch(() => "");
      if (value && type !== "hidden" && await field.isVisible().catch(() => false)) await field.fill(value, { timeout: boundedTimeout(config, 2_500) }).catch(() => undefined);
    }
  }
  return decision;
}

/** Scores choices in an auth-method screen, keeping email/password ahead of OAuth. */
export function scoreAuthenticationMethod(label: string) {
  const text = label.replace(/\s+/g, " ").trim().toLowerCase();
  if (!text || multiStepOAuth.test(text)) return -1_000;
  if (/\b(?:create\s+account|sign\s*up|register)\b/i.test(text)) return -500;
  if (/\bcontinue\s+with\s+(?:an?\s+)?e-?mail\b/i.test(text)) return 120;
  if (/\b(?:use|sign\s*in|log\s*in|login)\s+(?:with\s+)?e-?mail\b/i.test(text)) return 115;
  if (/\b(?:e-?mail|username|user\s*name|password)\b/i.test(text)) return 100;
  if (/\b(?:other|more)\s+options?\b/i.test(text)) return 70;
  return 0;
}

async function multiStepScopes(page: import("playwright").Page): Promise<LoginScope[]> {
  const scopes: LoginScope[] = [];
  for (const selector of multiStepDialogSelectors) {
    const matches = page.locator(selector);
    const count = Math.min(await matches.count().catch(() => 0), 24);
    for (let index = 0; index < count; index += 1) {
      const dialog = matches.nth(index);
      if (await dialog.isVisible({ timeout: 400 }).catch(() => false)) scopes.push(dialog);
    }
  }
  const forms = page.locator("form");
  const formCount = Math.min(await forms.count().catch(() => 0), 40);
  for (let index = 0; index < formCount; index += 1) {
    const form = forms.nth(index);
    if (await form.isVisible({ timeout: 400 }).catch(() => false)) scopes.push(form);
  }
  for (const frame of page.frames().slice(1, 13)) {
    if (await frame.locator("body").isVisible({ timeout: 400 }).catch(() => false)) scopes.push(frame);
  }
  scopes.push(page);
  return scopes;
}

async function multiStepField(scopes: LoginScope[], selectors: string[]): Promise<MultiStepField | null> {
  for (const scope of scopes) {
    const locator = await firstVisibleIn(scope, selectors);
    if (locator) return { locator, scope };
  }
  return null;
}

async function waitForAuthSurface(page: import("playwright").Page, config: ExtractorConfig) {
  // SPA identity pages (including Craigslist) often reach DOMContentLoaded with
  // only a loading shell. Wait for an actual sign-in control, or for loading to
  // settle, before scoring fields. A bounded wait prevents a broken page from
  // trapping the scraper indefinitely.
  await page.waitForFunction(() => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const fields = Array.from(document.querySelectorAll("input, textarea, select")).some(element => visible(element) && (element.getAttribute("type") || "").toLowerCase() !== "hidden");
    const controls = Array.from(document.querySelectorAll("button, [role='button'], input[type='submit']")).some(element => visible(element) && /(?:continue|next|login|log in|sign in|verify)/i.test([(element as HTMLInputElement).value, (element as HTMLElement).innerText, element.getAttribute("aria-label")].filter(Boolean).join(" ")));
    const text = ((document.body as HTMLElement | null)?.innerText || "").replace(/\s+/g, " ").trim();
    return fields || controls || (document.readyState === "complete" && !/^loading[.!… ]*$/i.test(text));
  }, undefined, { timeout: boundedTimeout(config, 10_000) }).catch(() => undefined);
}

/**
 * A consent banner is not an authentication surface, but it can sit above the
 * header and prevent a real Login button from receiving a click. We only use
 * explicit opt-out controls from well-known consent managers; we never click a
 * generic “accept” button or make a more permissive privacy choice.
 */
async function dismissBlockingConsent(page: import("playwright").Page, config: ExtractorConfig) {
  const rejectSelectors = [
    "#onetrust-reject-all-handler",
    "#CybotCookiebotDialogBodyLevelButtonLevelOptinDecline",
    "#didomi-notice-disagree-button",
  ];
  for (const selector of rejectSelectors) {
    const control = page.locator(selector).first();
    if (!(await control.isVisible({ timeout: 250 }).catch(() => false))) continue;
    try {
      await control.click({ timeout: boundedTimeout(config, 2_000), noWaitAfter: true });
      await page.waitForTimeout(350);
      return true;
    } catch { /* Try the next explicit consent manager control. */ }
  }
  return false;
}

async function multiStepFingerprint(page: import("playwright").Page) {
  return page.locator("body").evaluate(body => {
    const visible = (element: Element) => {
      const style = window.getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const controls = Array.from(document.querySelectorAll("input, form, [role='dialog'], dialog")).filter(visible).slice(0, 40).map(element => element.tagName + ":" + (element.getAttribute("type") || "") + ":" + (element.getAttribute("name") || "") + ":" + (element.getAttribute("aria-label") || "")).join("|");
    return location.href + "|" + controls + "|" + ((body as HTMLElement).innerText || "").replace(/\s+/g, " ").slice(0, 1_500);
  }).catch(() => page.url());
}

async function multiStepScan(page: import("playwright").Page, auth: WebsiteAuthentication): Promise<MultiStepSurface> {
  const scopes = await multiStepScopes(page);
  const usernameSelectors = selectorList(auth.selectors?.username, ...multiStepUsernameSelectors);
  const passwordSelectors = selectorList(auth.selectors?.password, ...multiStepPasswordSelectors);
  // Prefer a scope containing both fields. This prevents a visible search box
  // in the page header from being paired with a password inside a modal.
  for (const scope of scopes) {
    const password = await firstVisibleIn(scope, passwordSelectors);
    if (!password) continue;
    const username = await firstVisibleIn(scope, usernameSelectors);
    if (username) return { scopes, username: { locator: username, scope }, password: { locator: password, scope }, fingerprint: await multiStepFingerprint(page) };
  }
  const password = await multiStepField(scopes, passwordSelectors);
  const username = password ? null : await multiStepField(scopes, usernameSelectors);
  return { scopes, username, password, fingerprint: await multiStepFingerprint(page) };
}

async function multiStepControls(scope: LoginScope) {
  const controls = scope.locator(browserClickableSelector);
  const candidates = await controls.evaluateAll(elements => elements.slice(0, 240).map(element => {
      const style = getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
      const input = element as HTMLInputElement;
      const label = [input.value, (element as HTMLElement).innerText, element.textContent, element.getAttribute("aria-label"), element.getAttribute("title"), element.getAttribute("data-testid")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      return { visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0, enabled: !input.disabled && element.getAttribute("aria-disabled") !== "true", label };
    })).catch(() => []);
  return candidates.flatMap((candidate, index) => candidate.visible && candidate.enabled ? [{ locator: controls.nth(index), label: candidate.label }] : []);
}

async function multiStepMethod(surface: MultiStepSurface, auth: WebsiteAuthentication, attempted: Set<string>): Promise<MultiStepControl | null> {
  const candidates: MultiStepControl[] = [];
  for (const scope of surface.scopes) {
    if (auth.selectors?.authMethodSelector) {
      const custom = scope.locator(auth.selectors.authMethodSelector).first();
      if (await custom.isVisible({ timeout: 500 }).catch(() => false)) candidates.push({ locator: custom, scope, label: "custom credential method", score: 1_000 });
    }
    for (const control of await multiStepControls(scope)) {
      const score = scoreAuthenticationMethod(control.label);
      if (score > 0 && !attempted.has(control.label + ":" + score)) candidates.push({ ...control, scope, score });
    }
  }
  return candidates.sort((left, right) => right.score - left.score)[0] ?? null;
}

async function multiStepTrigger(page: import("playwright").Page, auth: WebsiteAuthentication): Promise<MultiStepControl | null> {
  const candidates: MultiStepControl[] = [];
  if (auth.selectors?.openLogin) {
    const custom = page.locator(auth.selectors.openLogin).first();
    if (await custom.isVisible({ timeout: 500 }).catch(() => false)) candidates.push({ locator: custom, scope: page, label: "custom login trigger", score: 1_000 });
  }
  for (const control of await multiStepControls(page)) {
    if (unsafeAccountWords.test(control.label) || multiStepOAuth.test(control.label) || !loginOpenerWords.test(control.label)) continue;
    candidates.push({ ...control, scope: page, score: /\b(?:log\s*in|login|sign\s*in)\b/i.test(control.label) ? 100 : 50 });
  }
  return candidates.sort((left, right) => right.score - left.score)[0] ?? null;
}

function multiStepSubmitScore(label: string, step: "email" | "password") {
  const text = label.replace(/\s+/g, " ").trim().toLowerCase();
  if (multiStepOAuth.test(text) || /\b(?:create\s+account|sign\s*up|register)\b/i.test(text)) return -1_000;
  if (step === "email") {
    if (/\b(?:continue|next)\b/i.test(text)) return 120;
    if (/\b(?:log\s*in|login|sign\s*in|submit|enter)\b/i.test(text)) return 90;
  } else {
    if (/\b(?:log\s*in|login|sign\s*in|submit|enter)\b/i.test(text)) return 120;
    if (/\bcontinue\b/i.test(text)) return 90;
  }
  return 0;
}

async function multiStepSubmit(field: MultiStepField, auth: WebsiteAuthentication, step: "email" | "password"): Promise<MultiStepControl | null> {
  const form = field.locator.locator("xpath=ancestor::form[1]").first();
  const nearest = await form.isVisible({ timeout: 400 }).catch(() => false) ? form : field.scope;
  const candidates: MultiStepControl[] = [];
  for (const scope of [nearest, field.scope]) {
    if (auth.selectors?.submit) {
      const custom = scope.locator(auth.selectors.submit).first();
      if (await custom.isVisible({ timeout: 500 }).catch(() => false)) candidates.push({ locator: custom, scope, label: "custom submit control", score: 1_000 });
    }
    for (const control of await multiStepControls(scope)) {
      const score = multiStepSubmitScore(control.label, step);
      if (score > 0) candidates.push({ ...control, scope, score });
    }
  }
  return candidates.sort((left, right) => right.score - left.score)[0] ?? null;
}

async function multiStepWait(page: import("playwright").Page, before: string, config: ExtractorConfig) {
  const deadline = Date.now() + Math.min(boundedTimeout(config, 2_500), 2_500);
  let networkActivity = false;
  const onResponse = () => { networkActivity = true; };
  page.on("response", onResponse);
  try {
    do {
      if (networkActivity || await multiStepFingerprint(page) !== before) return;
      await page.waitForTimeout(100);
    } while (Date.now() < deadline);
  } finally {
    page.off("response", onResponse);
  }
}

async function multiStepScreenshot(page: import("playwright").Page, filename: string) {
  // Diagnostic captures must never be written to the application filesystem:
  // deployments are often ephemeral and auth screenshots can be sensitive.
  // They are opt-in, redacted in the browser, and streamed straight to
  // Cloudinary. No local file or folder is created.
  if (process.env.AUTH_DEBUG_SCREENSHOTS !== "true") return;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) return;
  try {
    await page.locator("input[type='password'], input[autocomplete='current-password']").evaluateAll(inputs => inputs.forEach(input => {
      // Styling masks the rendered value without altering the live form value.
      const element = input as HTMLInputElement;
      element.style.setProperty("-webkit-text-security", "disc"); element.style.color = "transparent"; element.style.textShadow = "0 0 8px #111";
    })).catch(() => undefined);
    const image = await page.screenshot({ type: "png", fullPage: true, mask: [page.locator("input, textarea, [contenteditable='true']")] });
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
    await new Promise<void>((resolve, reject) => cloudinary.uploader.upload_stream({
      folder: "max7-ai/scraper-auth-debug",
      public_id: `${Date.now()}-${filename.replace(/\\.png$/i, "")}`,
      resource_type: "image",
      overwrite: false,
    }, error => error ? reject(error) : resolve()).end(image));
  } catch { /* A diagnostic snapshot must never interrupt sign-in. */ }
}

async function multiStepAlreadyAuthenticated(page: import("playwright").Page, auth: WebsiteAuthentication) {
  return Boolean(
    auth.selectors?.authSuccess && await page.locator(auth.selectors.authSuccess).first().isVisible({ timeout: 500 }).catch(() => false)
    || await page.getByText(/\b(?:log\s*out|sign\s*out)\b/i).first().isVisible({ timeout: 500 }).catch(() => false)
    || await page.locator("[data-testid*='avatar' i], [data-testid*='profile' i], [class*='avatar' i], [class*='user-menu' i]").first().isVisible({ timeout: 500 }).catch(() => false),
  );
}

async function multiStepRejected(page: import("playwright").Page) {
  return multiStepFailure.test(await page.locator("body").innerText({ timeout: 1_000 }).catch(() => ""));
}

async function authenticateWebsiteStateMachine(page: import("playwright").Page, root: string, config: ExtractorConfig, emit: (stage: string) => void) {
  const requestedAuth = config.authentication;
  if (!requestedAuth?.enabled) return;
  if (!requestedAuth.username) throw new Error("Login required: provide username/email for this job.");
  const originalTargetUrl = root;
  const auth: WebsiteAuthentication = {
    ...requestedAuth,
    selectors: { ...knownAuthenticationSelectors(originalTargetUrl), ...requestedAuth.selectors },
  };
  const mode = auth.mode ?? "auto";
  let state: AuthState = "AUTH_TRIGGER";
  let fallbackVisited = false; let suppliedLoginUnavailable = false; let submitAttempts = 0; let verifyAttempts = 0;
  let magicLinkRequested = false; let magicLinkOptionRevealed = false;
  const isCraigslistAuthentication = (() => { try { const host = new URL(originalTargetUrl).hostname.toLowerCase(); return host === "craigslist.org" || host.endsWith(".craigslist.org"); } catch { return false; } })();
  let authPage = page;
  let popupPage: import("playwright").Page | null = null;
  const popupHandler = (candidate: import("playwright").Page) => { if (candidate !== page) popupPage = candidate; };
  page.context().on("page", popupHandler);
  const attemptedMethods = new Set<string>();
  const scan = () => multiStepScan(authPage, auth);
  const transition = async (next: AuthState, surface: MultiStepSurface, wait = true) => {
    state = next;
    if (wait) await multiStepWait(authPage, surface.fingerprint, config);
    return scan();
  };
  const clickAndTransition = async (control: MultiStepControl, next: AuthState, surface: MultiStepSurface) => {
    const activity = multiStepWait(authPage, surface.fingerprint, config);
    try { await control.locator.click({ timeout: boundedTimeout(config), noWaitAfter: true }); }
    catch (error) { await activity; throw error; }
    await activity; state = next;
    return scan();
  };

  try {
    emit("[AUTH] Authentication required");
    // When the operator supplied a login URL, it is an instruction, not just a
    // last-resort hint. Opening it first avoids relying on a site's protected
    // target page to expose a login trigger (Loot uses this pattern).
    const initialAuthUrl = auth.loginUrl || originalTargetUrl;
    if (auth.loginUrl) {
      try { await browserGotoExplicitAuthPage(authPage, initialAuthUrl, config); }
      catch {
        // A copied login URL may be expired, redirect to a removed path, or be
        // temporarily unavailable. Preserve the same context and fall back to
        // normal sign-in discovery from the authorized target.
        suppliedLoginUnavailable = true; fallbackVisited = true;
        emit("[AUTH] Supplied login page unavailable; finding sign-in from website");
        await browserGoto(authPage, originalTargetUrl, originalTargetUrl, config);
      }
    } else await browserGoto(authPage, initialAuthUrl, originalTargetUrl, config);
    if (await dismissBlockingConsent(authPage, config)) emit("[AUTH] Cookie consent dismissed");
    await waitForAuthSurface(authPage, config);
    await multiStepScreenshot(authPage, "auth-01-target.png");
    let surface = await scan();
    for (let step = 0; step < 16; step += 1) {
      // Craigslist's verification page exposes both a retry submit and a
      // two-stage email-link flow. An AI click can choose the retry submit and
      // race the deterministic state machine, so keep this known flow purely
      // rule-driven.
      if (!isCraigslistAuthentication) await consultScraperAi(authPage, "authentication", emit, config);
      const candidatePopup = popupPage as import("playwright").Page | null;
      if (candidatePopup && !candidatePopup.isClosed() && candidatePopup !== authPage) {
        try {
          await candidatePopup.waitForLoadState("domcontentloaded", { timeout: boundedTimeout(config, 3_000) }).catch(() => undefined);
          // A site may host its credential form on an auth subdomain or a
          // trusted identity host. The popup was opened by the target page,
          // so validate it as a public URL first and only proceed once a real
          // credential surface is present.
          await validatePublicUrl(candidatePopup.url());
          authPage = candidatePopup;
          await waitForAuthSurface(authPage, config);
          surface = await scan();
          state = "AUTH_MODAL_OPEN";
          emit("[AUTH] Login window detected");
        } catch { popupPage = null; }
      }
      if (await dismissBlockingConsent(authPage, config)) {
        emit("[AUTH] Cookie consent dismissed");
        surface = await scan();
      }
      const protection = await pageProtectionStatus(authPage);
      const otpFields = authPage.locator("input[autocomplete='one-time-code'], input[name*='otp' i], input[name*='verification' i], input[name='code' i], input[inputmode='numeric'][maxlength='1']");
      const visibleOtp = [];
      for (let index = 0; index < Math.min(await otpFields.count(), 12); index++) {
        if (await otpFields.nth(index).isVisible()) visibleOtp.push(otpFields.nth(index));
      }
      if (visibleOtp.length && config.requestOtp) {
        emit("[AUTH] Enter the verification code sent to your email or phone (expires in 5 minutes)");
        const code = (await config.requestOtp(authPage.url())).replace(/[ -]/g, "");
        if (visibleOtp.length > 1) {
          if (code.length !== visibleOtp.length) throw new Error("OTP length does not match the website fields. Restart and try again.");
          for (let index = 0; index < visibleOtp.length; index++) await visibleOtp[index].fill(code[index]);
        } else await visibleOtp[0].fill(code);
        const verify = authPage.getByRole("button", { name: /^(?:verify|confirm|continue|submit|sign in|log in)(?: code)?$/i }).first();
        if (await verify.isVisible().catch(() => false)) await verify.click();
        else await visibleOtp[visibleOtp.length - 1].press("Enter");
        surface = await transition("AUTH_VERIFY", surface);
        emit("[AUTH] Verification code submitted");
        continue;
      }
      if (isCraigslistAuthentication && !magicLinkRequested && config.requestOtp) {
        const controls = authPage.locator("input[type='submit'], input[type='button'], button");
        let craigslistEmailLink: import("playwright").Locator | null = null;
        for (let index = 0; index < Math.min(await controls.count(), 30); index += 1) {
          const control = controls.nth(index);
          const label = `${await control.getAttribute("value").catch(() => "") || ""} ${await control.innerText().catch(() => "") || ""}`.replace(/\s+/g, " ").trim();
          if (/e-?mail\s+(?:me\s+)?a?\s*(?:one[ -]?time\s+)?(?:login|sign[ -]?in)\s+link/i.test(label) && await control.isVisible().catch(() => false)) {
            craigslistEmailLink = control; break;
          }
        }
        if (craigslistEmailLink) {
          magicLinkRequested = true;
          emit("[AUTH] Requesting Craigslist one-time login link");
          const craigslistEmail = await firstVisibleLocator(authPage, ["#inputEmailHandle", "input[name='inputEmailHandle']", "input[type='email']", "input[name*='email' i]", "input[name*='handle' i]"]);
          const craigslistPassword = await firstVisibleLocator(authPage, ["#inputPassword", "input[name='inputPassword']", "input[type='password']"]);
          if (!craigslistEmail) throw new Error("unsupported_auth: Craigslist email field was not available for link authentication.");
          await craigslistEmail.fill(auth.username!);
          if (craigslistPassword) await craigslistPassword.fill("");
          const beforeMagicRequest = await multiStepFingerprint(authPage);
          await craigslistEmailLink.click({ timeout: boundedTimeout(config), noWaitAfter: true, force: true });
          await multiStepWait(authPage, beforeMagicRequest, config);
          emit("[AUTH] Craigslist login email requested; waiting for admin link");
          const link = (await config.requestOtp(authPage.url(), "link")).trim();
          await validatePublicUrl(link);
          await authPage.goto(link, { waitUntil: "domcontentloaded", timeout: boundedTimeout(config, 30_000) });
          surface = await transition("AUTH_VERIFY", surface);
          emit("[AUTH] Craigslist one-time login link opened in the secure browser session");
          continue;
        }
      }
      const revealMagicLink = authPage.locator("a").filter({ hasText: /click here|use (?:an? )?(?:email|one[ -]?time) link/i }).first();
      const sendMagicLink = authPage.locator("input[type='submit'][value*='login link' i], input[type='button'][value*='login link' i], input[value*='sign-in link' i], input[value*='email link' i], button:has-text('E-mail a login link'), button:has-text('Email a login link'), button:has-text('Send login link'), button:has-text('Send sign-in link')").first();
      if (!magicLinkOptionRevealed && !magicLinkRequested && await revealMagicLink.isVisible().catch(() => false)) {
        magicLinkOptionRevealed = true;
        emit("[AUTH] Opening the one-time sign-in link option");
        await revealMagicLink.click({ timeout: boundedTimeout(config), noWaitAfter: true, force: true });
        await multiStepWait(authPage, surface.fingerprint, config);
        surface = await scan();
        continue;
      }
      if (!magicLinkRequested && config.requestOtp && await sendMagicLink.isVisible().catch(() => false)) {
        magicLinkRequested = true;
        emit("[AUTH] Requesting a one-time sign-in link at the authentication email");
        const magicEmail = await firstVisibleLocator(authPage, ["#inputEmailHandle", "input[name='inputEmailHandle']", "input[type='email']", "input[name*='email' i]", "input[name*='handle' i]"]);
        if (magicEmail) await magicEmail.fill(auth.username!);
        await sendMagicLink.click({ timeout: boundedTimeout(config), noWaitAfter: true, force: true });
        await multiStepWait(authPage, surface.fingerprint, config);
        surface = await scan();
        const link = (await config.requestOtp(authPage.url(), "link")).trim();
        await validatePublicUrl(link);
        await authPage.goto(link, { waitUntil: "domcontentloaded", timeout: boundedTimeout(config, 30_000) });
        surface = await transition("AUTH_VERIFY", surface);
        emit("[AUTH] One-time sign-in link opened in the secure browser session");
        continue;
      }
      const authText = await authPage.locator("body").innerText({ timeout: 1_000 }).catch(() => "");
      const waitsForMagicLink = /(?:check|sent|open).{0,80}(?:email|inbox)|(?:magic|sign[ -]?in|verification|one[ -]?time|login).{0,50}link/i.test(authText) && !surface.password && !surface.username;
      if (waitsForMagicLink && config.requestOtp) {
        emit("[AUTH] Waiting for the sign-in link sent to the authentication email");
        const link = (await config.requestOtp(authPage.url(), "link")).trim();
        await validatePublicUrl(link);
        await authPage.goto(link, { waitUntil: "domcontentloaded", timeout: boundedTimeout(config, 30_000) });
        surface = await transition("AUTH_VERIFY", surface);
        emit("[AUTH] Sign-in link opened in the secure browser session");
        continue;
      }
      if (protection) throw new Error(protection + ": authentication requires user interaction.");

      if (state === "AUTH_TRIGGER") {
        if (await multiStepAlreadyAuthenticated(authPage, auth)) { surface = await transition("AUTH_VERIFY", surface, false); continue; }
        if (surface.username) { surface = await transition("AUTH_EMAIL_STEP", surface); continue; }
        if (surface.password) { surface = await transition("AUTH_PASSWORD_STEP", surface); continue; }
        if (mode !== "page") {
          const trigger = await multiStepTrigger(authPage, auth);
          if (trigger) {
            emit("[AUTH] Login trigger detected");
            surface = await clickAndTransition(trigger, "AUTH_MODAL_OPEN", surface);
            await multiStepScreenshot(authPage, "auth-02-login-modal.png");
            emit("[AUTH] Modal opened");
            continue;
          }
        }
        // A supplied Login URL is authoritative in both Auto and Login page
        // modes. The previous mixed || / ?: expression was easy to misread and
        // made this fallback brittle for explicit login-page jobs.
        const fallback = !suppliedLoginUnavailable && auth.loginUrl || (mode === "auto" ? await inferLoginUrl(page, originalTargetUrl, config) : "");
        if (fallback && !fallbackVisited) {
          fallbackVisited = true; emit("[AUTH] Opening login page");
          if (auth.loginUrl) await browserGotoExplicitAuthPage(authPage, fallback, config);
          else await browserGoto(authPage, fallback, originalTargetUrl, config);
          if (await dismissBlockingConsent(authPage, config)) emit("[AUTH] Cookie consent dismissed");
          await waitForAuthSurface(authPage, config);
          surface = await scan(); state = "AUTH_MODAL_OPEN";
          await multiStepScreenshot(authPage, "auth-02-login-modal.png");
          continue;
        }
        throw new Error("unsupported_auth: sign-in interface could not be detected automatically.");
      }

      if (state === "AUTH_MODAL_OPEN") {
        if (surface.username) { surface = await transition("AUTH_EMAIL_STEP", surface); continue; }
        if (surface.password) { surface = await transition("AUTH_PASSWORD_STEP", surface); continue; }
        if (await multiStepMethod(surface, auth, attemptedMethods)) {
          emit("[AUTH] Authentication method selection detected");
          surface = await transition("AUTH_METHOD_SELECTION", surface);
          continue;
        }
        throw new Error("unsupported_auth: the sign-in interface has no credential-based authentication option.");
      }

      if (state === "AUTH_METHOD_SELECTION") {
        if (surface.username) { surface = await transition("AUTH_EMAIL_STEP", surface); continue; }
        const method = await multiStepMethod(surface, auth, attemptedMethods);
        if (!method) throw new Error("unsupported_auth: no unused email or username authentication option was found.");
        attemptedMethods.add(method.label + ":" + method.score);
        emit("[AUTH] Choosing email/password authentication");
        surface = await clickAndTransition(method, scoreAuthenticationMethod(method.label) >= 100 || method.score >= 1_000 ? "AUTH_EMAIL_STEP" : "AUTH_METHOD_SELECTION", surface);
        await multiStepScreenshot(authPage, "auth-03-method-selected.png");
        emit("[AUTH] Continue with email clicked");
        continue;
      }

      if (state === "AUTH_EMAIL_STEP") {
        if (!surface.username) {
          if (surface.password) { surface = await transition("AUTH_PASSWORD_STEP", surface); continue; }
          if (await multiStepMethod(surface, auth, attemptedMethods)) { surface = await transition("AUTH_METHOD_SELECTION", surface); continue; }
          throw new Error("unsupported_auth: an email or username field did not appear after selecting a login method.");
        }
        emit("[AUTH] Email field detected");
        await surface.username.locator.fill(auth.username!);
        await multiStepScreenshot(authPage, "auth-04-email-step.png");
        if (surface.password) { surface = await transition("AUTH_PASSWORD_STEP", surface); continue; }
        const submit = await multiStepSubmit(surface.username, auth, "email");
        if (!submit) throw new Error("unsupported_auth: unable to find the email-step continue control.");
        surface = await clickAndTransition(submit, "AUTH_PASSWORD_STEP", surface);
        emit("[AUTH] Email submitted");
        continue;
      }

      if (state === "AUTH_PASSWORD_STEP") {
        if (!surface.password) {
          if (await multiStepAlreadyAuthenticated(authPage, auth)) { surface = await transition("AUTH_VERIFY", surface); continue; }
          throw new Error("unsupported_auth: a password field did not appear after the email step.");
        }
        emit("[AUTH] Password field detected");
        if (!auth.password) throw new Error("login_failed: this website requires a password. Add it and restart.");
        await surface.password.locator.fill(auth.password);
        await multiStepScreenshot(authPage, "auth-05-password-step.png");
        const submit = await multiStepSubmit(surface.password, auth, "password");
        if (!submit) throw new Error("unsupported_auth: unable to find the password submit control.");
        submitAttempts += 1;
        surface = await clickAndTransition(submit, "AUTH_SUBMIT", surface);
        emit("[AUTH] Credentials submitted");
        continue;
      }

      if (state === "AUTH_SUBMIT") {
        if (await multiStepRejected(authPage)) throw new Error("login_failed: the website rejected the supplied credentials.");
        if (await multiStepAlreadyAuthenticated(authPage, auth) || !surface.password) { surface = await transition("AUTH_VERIFY", surface); continue; }
        if (submitAttempts < 2) { surface = await transition("AUTH_PASSWORD_STEP", surface); continue; }
        surface = await transition("AUTH_VERIFY", surface);
        continue;
      }

      if (state === "AUTH_VERIFY") {
        if (await multiStepAlreadyAuthenticated(authPage, auth) || !surface.password) {
          emit("[AUTH] Authentication verified");
          surface = await transition("AUTH_COMPLETE", surface, false);
          continue;
        }
        if (await multiStepRejected(authPage)) throw new Error("login_failed: the website rejected the supplied credentials.");
        if (verifyAttempts++ < 2) { surface = await transition("AUTH_VERIFY", surface); continue; }
        throw new Error("login_failed: authentication could not be verified.");
      }

      if (state === "AUTH_COMPLETE") {
        emit("[AUTH] Returning to original target");
        if (authPage !== page && !authPage.isClosed()) await authPage.close().catch(() => undefined);
        authPage = page;
        await browserGoto(page, originalTargetUrl, originalTargetUrl, config);
        const protectionAfterReturn = await pageProtectionStatus(page);
        if (protectionAfterReturn) throw new Error(protectionAfterReturn + ": authentication succeeded, but target page could not be reopened.");
        if (!(await multiStepAlreadyAuthenticated(page, auth))) await waitForAuthSurface(page, config);
        const afterReturn = await scan();
        if (!(await multiStepAlreadyAuthenticated(page, auth) || !afterReturn.password)) throw new Error("login_failed: authenticated session was not retained after returning to the target.");
        emit("[AUTH] Target session restored");
        page.context().off("page", popupHandler);
        return;
      }
    }
    throw new Error("unsupported_auth: authentication exceeded the bounded interaction limit.");
  } catch (error) {
    await multiStepScreenshot(authPage, "auth-06-failed.png");
    page.context().off("page", popupHandler);
    throw error;
  }
}

async function browserSurface(page: import("playwright").Page): Promise<BrowserSurface> {
  return page.locator("body").evaluate(body => {
    const visible = (element: Element) => {
      const style = window.getComputedStyle(element);
      const rect = (element as HTMLElement).getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const clean = (value: string, max = 2_000) => value.replace(/\s+/g, " ").trim().slice(0, max);
    const semantic = ["[data-testid*='seller' i]", "[data-testid*='profile' i]", "[data-testid*='contact' i]", "[class*='seller' i]", "[class*='profile' i]", "[class*='advertiser' i]", "[class*='contact' i]", "[itemprop='seller']", "[itemprop='name']", "[itemprop='telephone']", "[itemprop='email']", "[itemprop='address']", "[data-name]", "[data-email]", "[data-address]"];
    const regions = new Set<string>();
    document.querySelectorAll(semantic.join(",")).forEach(element => { if (visible(element)) { const text = clean((element as HTMLElement).innerText || element.textContent || ""); if (text) regions.add(text); } });
    document.querySelectorAll("button, a, [role='button']").forEach(element => {
      if (!visible(element)) return;
      const text = clean((element as HTMLElement).innerText || element.textContent || "", 300);
      if (!/(?:reveal|show\s+(?:phone|number|contact)|view\s+(?:phone|number)|contact\s+number|call\s+(?:seller|advertiser)|seller|advertiser|posted\s+by)/i.test(text)) return;
      const region = element.closest("aside, article, section, li, div");
      const regionText = clean((region as HTMLElement | null)?.innerText || text, 2_000);
      if (regionText) regions.add(regionText);
    });
    const telValues = Array.from(document.querySelectorAll("a[href^='tel:'], [itemprop='telephone']")).filter(visible).flatMap(element => [element.getAttribute("href")?.replace(/^tel:/i, "").split(/[?;]/)[0] || "", (element as HTMLElement).innerText || element.textContent || ""]).filter(Boolean);
    const mailValues = Array.from(document.querySelectorAll("a[href^='mailto:'], [itemprop='email']")).filter(visible).flatMap(element => [element.getAttribute("href")?.replace(/^mailto:/i, "").split("?")[0] || "", (element as HTMLElement).innerText || element.textContent || ""]).filter(Boolean);
    const attributeValues = Array.from(document.querySelectorAll("[data-phone], [data-phone-number], [data-telephone], [data-contact], [aria-label], [title]")).filter(visible).flatMap(element => ["data-phone", "data-phone-number", "data-telephone", "data-contact", "aria-label", "title"].map(attributeName => element.getAttribute(attributeName) || "")).filter(Boolean).map(value => clean(value, 300));
    const read = (selector: string) => Array.from(document.querySelectorAll(selector)).filter(visible).map(element => element instanceof HTMLMetaElement ? element.content : ((element as HTMLElement).innerText || element.textContent || element.getAttribute("content") || element.getAttribute("value") || "")).map(value => clean(value, 500)).filter(Boolean);
    const emailValues = [...mailValues, ...read("[data-email], [data-email-address], [class*='email' i], [aria-label*='email' i]")];
    const nameHints = read("[itemprop='name'], [itemprop='seller'], [data-name], [data-testid*='seller' i], [data-testid*='advertiser' i], [class*='seller' i], [class*='advertiser' i]");
    const addressHints = read("[itemprop='address'], [itemprop='streetAddress'], [itemprop='addressLocality'], [data-address], [data-testid*='address' i], [class*='address' i]");
    const locationHints = read("[itemprop='address'], [itemprop='addressLocality'], [data-testid*='location' i], [class*='location' i], meta[property='og:locality'], meta[name*='location' i]");
    const sellerProfileUrls = Array.from(document.querySelectorAll("a[href][itemprop='seller'], [data-testid*='seller' i] a[href], [data-testid*='profile' i] a[href], [class*='seller' i] a[href], [class*='advertiser' i] a[href]")).filter(visible).map(element => (element as HTMLAnchorElement).href).filter(Boolean);
    const bodyText = ((body as HTMLElement).innerText || body.textContent || "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n").trim().slice(0, 100_000);
    return { title: clean(document.querySelector("h1")?.textContent || document.title, 180), bodyText, regions: [...regions].slice(0, 24), telValues: [...new Set(telValues)], mailValues: [...new Set(mailValues)], emailValues: [...new Set(emailValues)], nameHints: [...new Set(nameHints)].slice(0, 16), addressHints: [...new Set(addressHints)].slice(0, 16), attributeValues, locationHints: [...new Set(locationHints)].slice(0, 8), sellerProfileUrls: [...new Set(sellerProfileUrls)].slice(0, 8) };
  });
}

function phoneFromBrowserSurface(surface: BrowserSurface, network: NetworkContactData, defaultCountry: string) {
  const candidates = [
    ...surface.telValues.map(value => ({ value, method: "tel_link" })),
    ...surface.regions.map(value => ({ value, method: "visible_contact" })),
    ...surface.attributeValues.map(value => ({ value, method: "dom_attribute" })),
    ...(surface.bodyText ? [{ value: surface.bodyText, method: "visible_text" }] : []),
  ];
  for (const candidate of candidates) {
    const phone = extractPhones(candidate.value, defaultCountry)[0] ?? normalizePhone(candidate.value, defaultCountry);
    if (phone) return { ...phone, method: candidate.method };
  }
  const networkPhone = network.phones[0];
  return networkPhone ? { ...networkPhone, method: "network_response" } : null;
}

function emailFromBrowserSurface(surface: BrowserSurface, network: NetworkContactData) {
  return [...surface.emailValues.flatMap(extractEmails), ...surface.mailValues.flatMap(extractEmails), ...surface.regions.flatMap(extractEmails), ...extractEmails(surface.bodyText), ...network.emails][0] ?? "";
}

function mergeNetworkContact(target: NetworkContactData, value: NetworkContactData) {
  const phones = new Map(target.phones.map(phone => [phone.phone, phone])); value.phones.forEach(phone => phones.set(phone.phone, phone));
  target.phones = [...phones.values()];
  target.emails = [...new Set([...target.emails, ...value.emails])];
  target.names = [...new Set([...target.names, ...value.names])];
}

function observeBrowserResponses(page: import("playwright").Page, defaultCountry: string) {
  const network: NetworkContactData = { phones: [], emails: [], names: [] };
  const pending = new Set<Promise<void>>();
  const onResponse = (response: import("playwright").Response) => {
    const contentType = response.headers()["content-type"] ?? "";
    const resourceType = response.request().resourceType();
    const length = Number(response.headers()["content-length"] ?? "0");
    if (!(resourceType === "fetch" || resourceType === "xhr" || /(?:json|javascript)/i.test(contentType)) || (Number.isFinite(length) && length > 1_500_000)) return;
    const task = response.json().then(payload => mergeNetworkContact(network, extractContactFromNetworkPayload(payload, defaultCountry))).catch(() => undefined).then(() => undefined);
    pending.add(task); void task.finally(() => pending.delete(task));
  };
  page.on("response", onResponse);
  return {
    network,
    async settle(timeoutMs = 3_500) {
      const outstanding = [...pending];
      if (!outstanding.length) return;
      await Promise.race([
        Promise.allSettled(outstanding),
        new Promise<void>(resolve => setTimeout(resolve, timeoutMs)),
      ]);
    },
    dispose() { page.off("response", onResponse); },
  };
}

function revealScore(label: string) {
  const text = compact(label, 240);
  if (!text || unsafeClickWords.test(text)) return -100;
  let score = 0;
  revealWords.forEach((expression, index) => { if (expression.test(text)) score += 20 - index; });
  if (/\b(?:phone|number|contact|call)\b/i.test(text)) score += 4;
  return score;
}

async function findRevealControls(page: import("playwright").Page) {
  const controls = page.locator(browserClickableSelector);
  const count = Math.min(await controls.count(), 300);
  const candidates: Array<{ index: number; label: string; score: number }> = [];
  for (let index = 0; index < count; index += 1) {
    const locator = controls.nth(index);
    const candidate = await locator.evaluate(element => {
      const style = window.getComputedStyle(element);
      const rect = (element as HTMLElement).getBoundingClientRect();
      const label = (element as HTMLInputElement).value || (element as HTMLElement).innerText || element.textContent || element.getAttribute("aria-label") || element.getAttribute("title") || element.getAttribute("data-testid") || element.getAttribute("data-cy") || "";
      return { visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0, label: label.replace(/\s+/g, " ").trim() };
    }).catch(() => null);
    if (!candidate?.visible) continue;
    const score = revealScore(candidate.label);
    if (score > 0) candidates.push({ index, label: candidate.label, score });
  }
  return candidates.sort((left, right) => right.score - left.score);
}

async function revealBrowserContact(page: import("playwright").Page, config: ExtractorConfig, onStage?: (stage: string) => void): Promise<BrowserReveal> {
  const attempted = new Set<string>();
  const labels: string[] = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    const controls = await findRevealControls(page);
    const control = controls.find(item => !attempted.has(item.label));
    if (!control) break;
    attempted.add(control.label);
    const locator = page.locator(browserClickableSelector).nth(control.index);
    // Reveal contact information without launching calls or composing messages.
    const href = await locator.getAttribute("href").catch(() => null);
    if (href && /^(?:tel:|mailto:|sms:)/i.test(href)) continue;
    try {
      const before = await page.locator("body").innerText();
      await locator.scrollIntoViewIfNeeded();
      onStage?.("[REVEAL] Opening contact details");
      await locator.click({ timeout: boundedTimeout(config), noWaitAfter: true });
      labels.push(control.label);
      await page.waitForFunction(initial => document.body.innerText !== initial, before, { timeout: boundedTimeout(config, 3_000) }).catch(() => undefined);
    } catch { /* Try remaining reveal controls after a stale element. */ }
  }
  return { clicked: labels.length > 0, label: labels.join("; ") };
}

async function discoverBrowserListingLinks(page: import("playwright").Page, currentUrl: string, root: string, config: ExtractorConfig) {
  const anchors = await page.locator("a[href]").evaluateAll(nodes => nodes.slice(0, 1_200).map(node => {
    const link = node as HTMLAnchorElement;
    // A bare <li> is usually navigation. Only containers carrying an ad/listing
    // signal count as cards, so category menus cannot become detail targets.
    const card = link.closest("article, li, [class*='card' i], [class*='listing' i], [class*='result' i], [class*='product' i], [class*='property' i], [class*='vehicle' i], [data-testid*='card' i], [data-testid*='listing' i], [data-testid*='result' i], [data-testid*='product' i]");
    const parent = card || link.parentElement;
    const image = Boolean(card?.querySelector("img, picture"));
    const commercial = /(?:price|currency|amount|seller|advertiser|mileage|bedroom|description)/i.test((card?.outerHTML || "").slice(0, 3_000));
    const semanticCard = /(?:card|listing|result|product|property|vehicle|advert)/i.test(`${card?.className || ""} ${card?.getAttribute("data-testid") || ""}`);
    const inCategoryNavigation = Boolean(link.closest("nav, [role='navigation'], [class*='category' i], [data-testid*='category' i]"));
    return { href: link.href, text: (link.innerText || link.textContent || link.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 180), context: (parent?.outerHTML || "").slice(0, 1_800), inCard: Boolean(card) && (semanticCard || image || commercial), cardSignal: semanticCard || image || commercial, inCategoryNavigation };
  }));
  const candidates = new Map<string, LinkCandidate>();
  anchors.forEach(anchor => {
    const url = absoluteUrl(anchor.href, currentUrl);
    if (!url || url === normalizeUrl(currentUrl) || !sameAllowedDomain(url, root, config)) return;
    if (paginationWords.test(anchor.text) || /[?&](?:page|p|offset)=\d+|\/page\/\d+/i.test(url)) return;
    const score = scoreCandidateLink({ url, anchorText: anchor.text, parentContext: anchor.context, currentPageType: "classified" }) + (anchor.inCard ? 2 : 0);
    const pathLooksLikeAd = /\/(?:ad|ads|listing|item|product|property|properties|cars?|vehicles?|p)\/[^/?#]*(?:\d{2,}|[a-z0-9]+-[a-z0-9-]{3,})/i.test(new URL(url).pathname);
    if (anchor.inCategoryNavigation || !anchor.inCard || (!anchor.cardSignal && !pathLooksLikeAd) || (score < 3 && anchor.text.length < 2)) return;
    const existing = candidates.get(url);
    if (!existing || existing.score < score) candidates.set(url, { url, anchorText: anchor.text, parentContext: anchor.context, score, kind: "detail" });
  });
  return [...candidates.values()].sort((left, right) => right.score - left.score);
}

/** Category hubs are result pages, not ads. Queue them separately so a hub URL
 * expands into its category ad lists before individual ads are opened. */
async function discoverBrowserCategoryLinks(page: import("playwright").Page, currentUrl: string, root: string, config: ExtractorConfig) {
  const anchors = await page.locator("a[href]").evaluateAll(nodes => nodes.slice(0, 1_200).map(node => {
    const link = node as HTMLAnchorElement;
    const parent = link.closest("nav, [role='navigation'], [class*='category' i], [data-testid*='category' i]") || link.parentElement;
    return { href: link.href, text: (link.innerText || link.textContent || "").replace(/\s+/g, " ").trim().slice(0, 180), context: (parent?.outerHTML || "").slice(0, 1_800) };
  }));
  const categories = new Set<string>();
  for (const anchor of anchors) {
    const url = absoluteUrl(anchor.href, currentUrl);
    if (!url || url === normalizeUrl(currentUrl) || !sameAllowedDomain(url, root, config)) continue;
    const combined = `${url} ${anchor.text} ${anchor.context}`;
    if (ignoredLinkWords.test(combined) || unsafeAccountWords.test(combined)) continue;
    const pathLooksCategory = /\/(?:categor(?:y|ies)|browse|classifieds?)(?:\/|$)/i.test(new URL(url).pathname);
    const labelLooksCategory = /\b(?:categor(?:y|ies)|browse|all\s+(?:ads|listings)|for\s+sale|cars?(?:\s*&\s*vehicles?)?|vehicles?|property|jobs?|pets?|fashion|community|services?|home\s*(?:and|&)\s*garden)\b/i.test(anchor.text);
    const categoryContainer = /<(?:nav|menu)\b|role=["']navigation|(?:class|data-testid)=[^>]*(?:category|categories|menu)/i.test(anchor.context);
    if (pathLooksCategory || labelLooksCategory && categoryContainer) categories.add(url);
  }
  return [...categories];
}

async function findBrowserPagingAction(page: import("playwright").Page): Promise<BrowserPagingAction | null> {
  const next = await page.locator("a[rel='next']").first();
  if (await next.isVisible({ timeout: 500 }).catch(() => false)) {
    const href = await next.getAttribute("href");
    if (href) return { href, label: "Next" };
  }
  const controls = page.locator(browserClickableSelector);
  const count = Math.min(await controls.count(), 160);
  const numeric: Array<{ index: number; value: number; current: boolean; href: string | null; label: string }> = [];
  for (let index = 0; index < count; index += 1) {
    const locator = controls.nth(index);
    const candidate = await locator.evaluate(element => {
      const style = window.getComputedStyle(element); const rect = (element as HTMLElement).getBoundingClientRect();
      return { visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0, label: ((element as HTMLInputElement).value || (element as HTMLElement).innerText || element.textContent || element.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(), href: element.getAttribute("href"), current: element.getAttribute("aria-current") === "page" || element.classList.contains("active") || element.classList.contains("current") };
    }).catch(() => null);
    if (!candidate?.visible || unsafeClickWords.test(candidate.label)) continue;
    if (/^(?:next|next\s+page|more\s+results|load\s+more)$/i.test(candidate.label)) return candidate.href ? { href: candidate.href, label: candidate.label } : { controlIndex: index, label: candidate.label };
    if (/^\d+$/.test(candidate.label)) numeric.push({ index, value: Number(candidate.label), current: candidate.current, href: candidate.href, label: candidate.label });
  }
  const current = numeric.find(candidate => candidate.current)?.value;
  const following = numeric.filter(candidate => current ? candidate.value === current + 1 : candidate.value === 2).sort((left, right) => left.value - right.value)[0];
  return following ? following.href ? { href: following.href, label: following.label } : { controlIndex: following.index, label: following.label } : null;
}

async function clickLoadMore(page: import("playwright").Page, index: number, config: ExtractorConfig) {
  const before = await page.locator("a[href]").evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).href).join("|")).catch(() => "");
  await page.locator(browserClickableSelector).nth(index).click({ timeout: boundedTimeout(config), noWaitAfter: true });
  await page.waitForFunction(previous => Array.from(document.querySelectorAll("a[href]")).map(node => (node as HTMLAnchorElement).href).join("|") !== previous, before, { timeout: boundedTimeout(config, 5_000) }).catch(() => undefined);
}

function statusFromBrowserError(error: unknown): BrowserListingOutcome["status"] {
  const message = error instanceof Error ? error.message : "";
  if (/captcha/i.test(message)) return "captcha_required";
  if (/mfa|required.*(?:otp|two.factor)/i.test(message)) return "parse_failed";
  if (/blocked|access denied/i.test(message)) return "blocked";
  if (/timeout/i.test(message)) return "timeout";
  if (/navigation|allowed domain|reachable|resolve/i.test(message)) return "navigation_failed";
  return "parse_failed";
}

const geocodeCache = new Map<string, Promise<ListingLocation | null>>();

type LocationCountryHint = "IN" | "GB" | null;

/** A short city-only location is ambiguous to a global geocoder. These are
 * high-confidence Indian identifiers, not a guess based on a person's name. */
function locationCountryHint(displayLocation: string, surface?: BrowserSurface): LocationCountryHint {
  const text = `${displayLocation} ${surface?.bodyText ?? ""}`.replace(/\s+/g, " ").toLowerCase();
  if (/\b(?:india|chandigarh|mohali|panchkula|new delhi|mumbai|bengaluru|bangalore|hyderabad|kolkata|chennai|pune|ahmedabad)\b/.test(text)) return "IN";
  if (/\b(?:united kingdom|england|scotland|wales|northern ireland|london|croydon|manchester|birmingham|glasgow|edinburgh|cardiff|belfast)\b/.test(text)) return "GB";
  return null;
}

function coordinatesMatchCountry(latitude: number, longitude: number, country: LocationCountryHint) {
  // A globe pin should be omitted when it contradicts a known country hint.
  if (country === "IN") return latitude >= 6 && latitude <= 38 && longitude >= 68 && longitude <= 98;
  if (country === "GB") return latitude >= 49 && latitude <= 61 && longitude >= -9 && longitude <= 3;
  return true;
}

function locationFromSurface(surface: BrowserSurface) {
  const labelled = labelValue(surface.bodyText, ["address", "location", "city", "area", "whereabouts", "located"]);
  const candidate = surface.addressHints.find(value => value.length >= 3 && !/(?:login|phone|reveal|message)/i.test(value)) || labelled || surface.locationHints.find(value => value.length >= 3 && !/(?:login|phone|reveal|message)/i.test(value)) || "";
  return compact(candidate, 180);
}

export async function resolveListingLocation(displayLocation: string, countryHint: LocationCountryHint = locationCountryHint(displayLocation)): Promise<ListingLocation | null> {
  const query = `${displayLocation.trim().toLowerCase()}|${countryHint ?? ""}`;
  if (query.length < 3 || query.length > 180) return null;
  let pending = geocodeCache.get(query);
  if (!pending) {
    pending = (async () => {
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        const countryQuery = countryHint === "IN" ? `${displayLocation}, India` : countryHint === "GB" ? `${displayLocation}, United Kingdom` : displayLocation;
        const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(countryQuery)}`, { headers: { "Accept": "application/json", "User-Agent": process.env.GEOCODER_USER_AGENT || "AIWeConnect-Scraper/1.0" }, signal: controller.signal });
        const result = await response.json() as Array<{ lat?: string; lon?: string; display_name?: string; addresstype?: string; address?: { country_code?: string } }>;
        const first = result.find(candidate => !countryHint || candidate.address?.country_code?.toUpperCase() === countryHint);
        const latitude = Number(first?.lat); const longitude = Number(first?.lon);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
        return { displayLocation: compact(first?.display_name || displayLocation, 180), latitude, longitude, accuracy: /^(?:house|building|amenity)$/.test(first?.addresstype ?? "") ? "address" as const : "area" as const };
      } catch { return null; } finally { clearTimeout(timeout); }
    })();
    if (geocodeCache.size >= 1000) geocodeCache.clear();
    geocodeCache.set(query, pending);
  }
  return pending;
}

async function scrapeBrowserListing(context: import("playwright").BrowserContext, listingUrl: string, root: string, config: ExtractorConfig, onLocation?: (location: ListingLocation) => void, onStage?: (stage: string) => void): Promise<BrowserListingOutcome> {
  const page = await context.newPage();
  const observer = observeBrowserResponses(page, config.defaultCountry);
  let title = "";
  try {
    const navigation = await browserGoto(page, listingUrl, root, config);
    const protection = await pageProtectionStatus(page);
    if (protection) throw new Error(protection);
    await page.waitForFunction(() => Boolean(document.body?.innerText || document.body?.querySelector("a,button")), undefined, { timeout: boundedTimeout(config, 3_000) }).catch(() => undefined);
    await observer.settle();
    let surface = await browserSurface(page); title = resultTitleFromSurface(surface, navigation.url);
    let phone = phoneFromBrowserSurface(surface, observer.network, config.defaultCountry);
    let reveal: BrowserReveal = { clicked: false, label: "" };
    if (!phone || !emailFromBrowserSurface(surface, observer.network)) {
      reveal = await revealBrowserContact(page, config, onStage);
      await observer.settle();
      surface = await browserSurface(page);
      phone = phoneFromBrowserSurface(surface, observer.network, config.defaultCountry);
    }
    const email = emailFromBrowserSurface(surface, observer.network);
    const locationText = locationFromSurface(surface);
    const sellerProfileUrl = surface.sellerProfileUrls.map(value => absoluteUrl(value, navigation.url)).find(value => value && sameAllowedDomain(value, root, config)) || null;
    const coordinates = await page.evaluate(() => {
      const valid = (lat: unknown, lng: unknown) => {
        if (lat == null || lng == null || lat === "" || lng === "") return null;
        const latitude = Number(lat), longitude = Number(lng);
        return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
      };
      const read = (property: string) => { const element = document.querySelector(`[itemprop='${property}']`); return element?.getAttribute("content") || element?.textContent; };
      const microdata = valid(read("latitude"), read("longitude"));
      if (microdata) return microdata;
      const visit = (value: unknown, depth = 0): { latitude: number; longitude: number } | null => {
        if (!value || typeof value !== "object" || depth > 12) return null;
        const record = value as Record<string, unknown>;
        const match = valid(record.latitude, record.longitude);
        if (match) return match;
        for (const child of Object.values(record)) { const found = visit(child, depth + 1); if (found) return found; }
        return null;
      };
      for (const element of document.querySelectorAll("script[type='application/ld+json']")) {
        try { const found = visit(JSON.parse(element.textContent || "")); if (found) return found; } catch { /* Invalid structured data. */ }
      }
      return null;
    }).catch(() => null);
    const configuredCountry = config.defaultCountry.toUpperCase();
    const countryHint = locationCountryHint(locationText, surface) ?? (configuredCountry === "IN" || configuredCountry === "GB" ? configuredCountry : null);
    // Do not use coordinates from a global widget or analytics payload when the
    // detail page has no listing-specific location to associate with them.
    const location: ListingLocation | null = locationText && coordinates && coordinatesMatchCountry(coordinates.latitude, coordinates.longitude, countryHint) ? { ...coordinates, displayLocation: locationText, accuracy: "website" } : await resolveListingLocation(locationText, countryHint);
    if (location) onLocation?.(location);
    const name = extractSellerName([
      ...surface.nameHints.map(text => ({ text, weight: 45 })),
      ...surface.regions.map(text => ({ text, weight: 30 })),
      ...observer.network.names.map(text => ({ text, weight: 15 })),
    ]);
    if (name) onStage?.("[LISTING] Seller profile detected");
    const sourceDomain = new URL(navigation.url).hostname.toLowerCase();
    const status = phone ? "success" as const : reveal.clicked ? "no_phone" as const : "no_reveal_found" as const;
    if (phone) onStage?.("[PHONE] Phone acquired");
    return {
      status,
      record: {
        type: phone ? "contact" : pageTypeFromText(surface.bodyText), title, name: name?.fullName ?? null, description: null, price: priceFromText(surface.bodyText) || null, address: locationText || null,
        phone: phone?.phone ?? null, phoneOriginal: phone?.phoneOriginal ?? null, email: email || null, image: null, sourceUrl: root, detailUrl: navigation.url,
        data: {
          fullName: name?.fullName ?? "", firstName: name?.firstName ?? "", lastName: name?.lastName ?? "", listingTitle: title, sourceDomain,
          contactMethod: phone ? reveal.clicked ? "reveal_button" : phone.method : "", authenticated: Boolean(config.authentication?.enabled), scrapeStatus: status,
          revealLabel: reveal.label || undefined, sellerProfileUrl: sellerProfileUrl ?? undefined, location: location ?? undefined,
        },
      },
    };
  } catch (error) {
    const status = statusFromBrowserError(error);
    const safeTitle = title || compact(new URL(listingUrl).pathname.replace(/[-_/]+/g, " "), 180);
    return { status, record: { type: "generic", title: safeTitle || null, name: null, description: null, price: null, address: null, phone: null, phoneOriginal: null, email: null, image: null, sourceUrl: root, detailUrl: listingUrl, data: { scrapeStatus: status, authenticated: Boolean(config.authentication?.enabled) } } };
  } finally {
    observer.dispose();
    await page.close().catch(() => undefined);
  }
}

async function extractBrowserWebsiteResource(source: string, config: ExtractorConfig, onProgress?: (progress: ExtractionProgress) => void): Promise<ExtractionResult> {
  const root = normalizeUrl((await validatePublicUrl(source)).toString());
  const stats: ExtractionStats = { pagesVisited: 0, detailPagesVisited: 0, listingsFound: 0, contacts: 0, records: 0, failedPages: 0, links: 0, emails: 0, phones: 0, textChars: 0 };
  const errors: CrawlError[] = []; const records: GenericRecord[] = [];
  const emit = (stage: string, progress?: number) => {
    // Stages intentionally never include request credentials.
    console.info(stage);
    onProgress?.({ stage, progress, stats: progressStats(records, stats) });
  };
  let browser: import("playwright").Browser | null = null;
  let context: import("playwright").BrowserContext | null = null;
  let rootTitle = ""; let rootStatus = 200; let rootContentType = "text/html"; let stopped = false;
  try {
    browser = await launchAutomationBrowser();
    context = await browser.newContext();
    context.setDefaultTimeout(boundedTimeout(config));
    config.signal?.throwIfAborted();
    const liveContext = context;
    const abortBrowser = () => { void liveContext.close().catch(() => undefined); };
    config.signal?.addEventListener("abort", abortBrowser, { once: true });
    liveContext.once("close", () => config.signal?.removeEventListener("abort", abortBrowser));
    let capturing = false;
    const previewTimer = setInterval(() => {
      if (!config.onPreview || capturing) return;
      const previewPage = liveContext.pages().filter(candidate => !candidate.isClosed() && candidate.url() !== "about:blank").at(-1);
      if (!previewPage) return;
      capturing = true;
      void (async () => {
        try {
          const url = new URL(previewPage.url()); url.search = ""; url.hash = ""; url.username = ""; url.password = "";
          const image = await previewPage.screenshot({ type: "jpeg", quality: 45, timeout: 2_000, mask: [previewPage.locator("input, textarea, [contenteditable='true']")] });
          config.onPreview?.({ url: url.toString(), image: `data:image/jpeg;base64,${image.toString("base64")}`, capturedAt: new Date().toISOString() });
        } catch { /* Navigation can temporarily interrupt a frame. */ }
        finally { capturing = false; }
      })();
    }, 2_000);
    liveContext.once("close", () => clearInterval(previewTimer));
    emit("[SCRAPER] Browser session initialized", 8);
    const listingPage = await context.newPage();
    try {
      await authenticateWebsite(listingPage, root, config, emit);
      emit("[SCRAPER] Target connected", config.authentication?.enabled ? 20 : 15);
      const rootNavigation = await browserGoto(listingPage, root, root, config);
      rootStatus = rootNavigation.status; rootContentType = rootNavigation.contentType;
      const rootProtection = await pageProtectionStatus(listingPage);
      if (rootProtection === "captcha_required") throw new Error("captcha_required: the target website requires CAPTCHA and cannot be automated.");
      if (rootProtection === "blocked") throw new Error("blocked: the target website refused normal browser access.");
      const rootSurface = await browserSurface(listingPage); rootTitle = resultTitleFromSurface(rootSurface, rootNavigation.url); stats.textChars += rootSurface.bodyText.length;
      await consultScraperAi(listingPage, "discovery", emit);
      emit("[DISCOVERY] Starting listing discovery", 30);
      const listingUrls = new Set<string>();
      const scannedListingUrls = new Set<string>();
      const targetContacts = Math.max(1, Math.min(config.maxContacts, 5_000));
      let successful = 0;
      const detailProgress = () => {
        const knownListings = Math.max(scannedListingUrls.size, listingUrls.size, 1);
        return Math.min(92, 30 + Math.round(stats.detailPagesVisited / Math.min(targetContacts, knownListings) * 60));
      };
      const scanPreviewBatch = async () => {
        const remainingCapacity = Math.max(0, config.maxDetailPages - scannedListingUrls.size);
        const batch = [...listingUrls].filter(url => !scannedListingUrls.has(url)).slice(0, remainingCapacity);
        if (!batch.length || successful >= targetContacts) return;
        emit(`[SCAN] Opening ${batch.length} listing pages for contact details`, detailProgress());
        let batchCursor = 0;
        const scanWorker = async () => {
          while (true) {
            const index = batchCursor; batchCursor += 1;
            if (index >= batch.length || successful >= targetContacts) return;
            config.signal?.throwIfAborted();
            const url = batch[index]; scannedListingUrls.add(url); stats.detailPagesVisited += 1; stats.pagesVisited += 1;
            emit(`[LISTING ${scannedListingUrls.size}/${Math.min(config.maxDetailPages, listingUrls.size)}] Opening ad card`, detailProgress());
            const outcome = await scrapeBrowserListing(context as import("playwright").BrowserContext, url, root, config, location => {
              emit(`[LOCATION] Resolved: ${location.displayLocation}`, detailProgress());
              onProgress?.({ type: "listing_location", stage: `[LOCATION] Resolved: ${location.displayLocation}`, progress: detailProgress(), stats: progressStats(records, stats), location });
            }, stage => emit(stage, detailProgress()));
            config.signal?.throwIfAborted();
            records.push(outcome.record);
            onProgress?.({ type: "listing_record", stage: "[LISTING] Completed ad card", progress: detailProgress(), stats: progressStats(records, stats), record: outcome.record });
            if (outcome.status === "success") { successful += 1; emit(`[CONTACT] Saved phone-ready contact (${successful}/${targetContacts})`, detailProgress()); }
            else if (outcome.status === "no_phone" || outcome.status === "no_reveal_found") errors.push({ url, error: outcome.status });
            else { stats.failedPages += 1; errors.push({ url, error: outcome.status }); }
          }
        };
        await Promise.all(Array.from({ length: Math.min(config.concurrency, batch.length) }, () => scanWorker()));
      };
      const seenResultSets = new Set<string>(); const queuedResultPages = [normalizeUrl(listingPage.url())]; const seenResultPages = new Set<string>(); let resultPages = 0;
      while (queuedResultPages.length && resultPages < config.maxPages) {
        config.signal?.throwIfAborted();
        const queuedUrl = queuedResultPages.shift() as string;
        if (normalizeUrl(listingPage.url()) !== queuedUrl) await browserGoto(listingPage, queuedUrl, root, config);
        const currentUrl = normalizeUrl(listingPage.url());
        if (seenResultPages.has(currentUrl)) continue;
        seenResultPages.add(currentUrl);
        const links = await discoverBrowserListingLinks(listingPage, currentUrl, root, config);
        const categories = await discoverBrowserCategoryLinks(listingPage, currentUrl, root, config);
        // Category hubs may also render featured ads. Queue their category links
        // even when cards exist so every category is expanded and crawled.
        categories.forEach(url => { if (!seenResultPages.has(url) && !queuedResultPages.includes(url)) queuedResultPages.push(url); });
        const signature = `${currentUrl}|${links.map(link => link.url).sort().join("|")}`;
        if (seenResultSets.has(signature)) break;
        seenResultSets.add(signature); resultPages += 1; stats.pagesVisited += 1; stats.links += links.length;
        const currentSurface = currentUrl === normalizeUrl(rootNavigation.url) ? rootSurface : await browserSurface(listingPage);
        const singleListingSignals = currentSurface.telValues.length > 0 || (await findRevealControls(listingPage)).length > 0 || /\b(?:price|description|seller|advertiser|posted\s+by|make\s+an\s+offer)\b/i.test(currentSurface.bodyText);
        const rootLooksLikeListing = singleListingSignals && (links.length === 0 || links.length < 2);
        if (!rootLooksLikeListing && links.length === 0 && categories.length === 0) { errors.push({ url: currentUrl, error: "no_listings_found" }); emit("[DISCOVERY] No listings found", 20); continue; }
        if (rootLooksLikeListing) listingUrls.add(currentUrl);
        else links.forEach(link => listingUrls.add(link.url));
        stats.listingsFound = listingUrls.size;
        const discoveryProgress = Math.min(30, 15 + Math.round(Math.max(resultPages / config.maxPages, listingUrls.size / targetContacts) * 15));
        emit(rootLooksLikeListing ? "[DISCOVERY] Target is a listing page" : `[DISCOVERY] ${resultPages}/${config.maxPages} result pages · ${listingUrls.size}/${targetContacts} listing URLs`, discoveryProgress);
        // Open every ad card on this result page before moving to its next page.
        await scanPreviewBatch();
        if (!config.followPagination) continue;
        const action = await findBrowserPagingAction(listingPage);
        if (!action) continue;
        emit(`[PAGINATION] Moving to ${action.label}…`);
        try {
          if (action.href) {
            const next = await validateBrowserTarget(new URL(action.href, currentUrl).toString(), root, config);
            if (!seenResultPages.has(next) && !queuedResultPages.includes(next)) queuedResultPages.push(next);
          } else if (action.controlIndex !== undefined) {
            await clickLoadMore(listingPage, action.controlIndex, config);
            const next = normalizeUrl(listingPage.url());
            if (!seenResultPages.has(next)) queuedResultPages.unshift(next);
          }
        } catch (error) { errors.push({ url: currentUrl, error: `pagination_failed: ${error instanceof Error ? error.message : "unable to continue"}` }); }
      }
      stats.listingsFound = listingUrls.size;
      // Do not silently cap a large job at the historic 500-listing limit.
      // A listing can fail to expose a number, so inspect all discovered URLs
      // up to the configured 5,000-contact job capacity.
      const orderedListings = [...listingUrls].filter(url => !scannedListingUrls.has(url)).slice(0, Math.max(0, config.maxDetailPages - scannedListingUrls.size));
      emit(`[DISCOVERY] Complete: ${listingUrls.size} listing URLs found. Scanning ${orderedListings.length} remaining pages.`, 30);
      let cursor = 0;
      const worker = async () => {
        while (true) {
          const index = cursor; cursor += 1;
          if (index >= orderedListings.length || successful >= config.maxContacts) return;
          const url = orderedListings[index]; stats.detailPagesVisited += 1; stats.pagesVisited += 1;
          emit(`[LISTING ${index + 1}/${orderedListings.length}] Opening…`, 30 + Math.round(index / Math.max(1, orderedListings.length) * 60));
          const outcome = await scrapeBrowserListing(context as import("playwright").BrowserContext, url, root, config, location => {
            emit(`[LOCATION] Resolved: ${location.displayLocation}`, 30 + Math.round((index + 1) / Math.max(1, orderedListings.length) * 60));
            onProgress?.({ type: "listing_location", stage: `[LOCATION] Resolved: ${location.displayLocation}`, progress: 30 + Math.round((index + 1) / Math.max(1, orderedListings.length) * 60), stats: progressStats(records, stats), location });
          }, stage => emit(stage, 30 + Math.round(index / Math.max(1, orderedListings.length) * 60)));
          records.push(outcome.record);
          onProgress?.({ type: "listing_record", stage: "[LISTING] Completed ad card", progress: 30 + Math.round((index + 1) / Math.max(1, orderedListings.length) * 60), stats: progressStats(records, stats), record: outcome.record });
          if (outcome.status === "success") { successful += 1; emit(`[CONTACT] Saved phone-ready contact (${successful}/${config.maxContacts})`, 30 + Math.round((index + 1) / Math.max(1, orderedListings.length) * 60)); }
          else if (outcome.status === "no_phone" || outcome.status === "no_reveal_found") errors.push({ url, error: outcome.status });
          else { stats.failedPages += 1; errors.push({ url, error: outcome.status }); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(config.concurrency, orderedListings.length || 1) }, () => worker()));
    } finally { await listingPage.close().catch(() => undefined); }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to run browser website extraction.";
    // Authentication/CAPTCHA failures are job-level and should not silently fall back
    // to unauthenticated HTTP scraping.
    if (config.signal?.aborted) stopped = true;
    else if (/^(?:captcha_required|mfa_required|unsupported_auth|login_failed|blocked):/i.test(message)) throw new Error(message);
    else throw new Error(`Browser website extraction failed: ${message}`);
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
  let finalRecords = deduplicateRecords(records);
  if (!config.extractContacts) finalRecords = finalRecords.filter(record => record.type !== "contact");
  if (!config.extractListings) finalRecords = finalRecords.filter(record => record.type === "contact");
  if (config.contactRequiresPhone) finalRecords = finalRecords.filter(record => record.type !== "contact" || Boolean(record.phone));
  const finalStats = progressStats(finalRecords, stats);
  const leads = finalRecords.map(record => leadFromRecord(record, config.defaultCountry)).filter((lead): lead is ScrapedLead => Boolean(lead));
  onProgress?.({ stage: stopped ? `Extraction stopped: ${leads.length} contacts preserved` : `Records extracted: ${finalRecords.length}`, progress: stopped ? undefined : 100, stats: finalStats });
  return { sourceUrl: root, title: rootTitle, fetchedAt: new Date().toISOString(), statusCode: rootStatus, contentType: rootContentType, resourceType: "html", stats: finalStats, metrics: { records: finalStats.records, links: finalStats.links, contacts: finalStats.contacts, emails: finalStats.emails, phones: finalStats.phones, textChars: finalStats.textChars }, records: finalRecords, leads, errors, stopped };
}

/** Optional: Playwright is loaded only when it is installed by the deployment. */
async function renderedHtml(url: string, config: ExtractorConfig) {
  if (config.renderJavascript === "never") return "";
  try {
    const browser = await launchAutomationBrowser();
    try {
      const page = await browser.newPage();
      try { await page.goto(url, { waitUntil: "networkidle", timeout: config.timeoutMs }); return await page.content(); }
      finally { await page.close(); }
    } finally { await browser.close(); }
  } catch { return ""; }
}

function mergeValue<T>(left: T | null | undefined, right: T | null | undefined) { return left ?? right ?? null; }
export function mergeRecords(parent: GenericRecord, detail: GenericRecord) {
  const phone = parent.phone ? { phone: parent.phone, phoneOriginal: parent.phoneOriginal } : detail.phone ? { phone: detail.phone, phoneOriginal: detail.phoneOriginal } : null;
  const merged: GenericRecord = {
    type: phone ? "contact" : parent.type !== "generic" ? parent.type : detail.type,
    title: mergeValue(parent.title, detail.title), name: mergeValue(parent.name, detail.name), description: mergeValue(parent.description, detail.description), price: mergeValue(parent.price, detail.price), address: mergeValue(parent.address, detail.address),
    phone: phone?.phone ?? null, phoneOriginal: phone?.phoneOriginal ?? null, email: mergeValue(parent.email, detail.email), image: mergeValue(parent.image, detail.image),
    sourceUrl: parent.sourceUrl, detailUrl: parent.detailUrl ?? detail.detailUrl ?? detail.sourceUrl, data: { ...detail.data, ...parent.data },
  };
  return merged;
}

function recordKey(record: GenericRecord) {
  if (record.type === "contact" && record.phone) return `phone:${record.phone}`;
  if (record.detailUrl) return `url:${normalizeUrl(record.detailUrl)}`;
  return `listing:${[record.title ?? record.name ?? "", record.price ?? "", record.address ?? ""].map(value => String(value).toLowerCase()).join("|")}`;
}

export function deduplicateRecords(records: GenericRecord[]) {
  const unique = new Map<string, GenericRecord>();
  records.forEach(record => {
    if (record.type === "contact" && !record.phone) return;
    const key = recordKey(record);
    const existing = unique.get(key);
    if (!existing) unique.set(key, record);
    else unique.set(key, mergeRecords(existing, record));
  });
  return [...unique.values()].slice(0, maxRecords);
}

function leadFromRecord(record: GenericRecord, defaultCountry: string): ScrapedLead | null {
  if (record.type !== "contact" || !record.phone) return null;
  return { fullName: record.name ?? "", email: record.email ?? "", fax: stringValue(record.data.fax), phone: record.phone, tel: "", address: record.address ?? "", country: defaultCountry.toUpperCase(), sourceUrl: record.sourceUrl, detailUrl: record.detailUrl ?? undefined, sellerProfileUrl: stringValue(record.data.sellerProfileUrl) || undefined };
}

function progressStats(records: GenericRecord[], base: ExtractionStats) {
  const unique = deduplicateRecords(records);
  const contacts = unique.filter(record => record.type === "contact" && record.phone).length;
  const emails = new Set(unique.map(record => record.email).filter((value): value is string => Boolean(value))).size;
  const phones = new Set(unique.map(record => record.phone).filter((value): value is string => Boolean(value))).size;
  return { ...base, records: unique.length, contacts, emails, phones };
}

async function parseFetchedResource(resource: FetchedResource, config: ExtractorConfig): Promise<ParsedPage> {
  if (resource.resourceType === "pdf") {
    const extracted = await recordsFromPdf(resource.content, resource.url, config);
    return { title: extracted.title, records: extracted.records, links: [], textChars: extracted.text.length, resourceType: "pdf" };
  }
  const documentExtension = /\.(?:docx?|odt)$/i.test(new URL(resource.url).pathname);
  if (documentExtension) {
    const extracted = await recordsFromDocument(resource.content, resource.url, config);
    return { title: extracted.title, records: extracted.records, links: [], textChars: extracted.text.length, resourceType: "text" };
  }
  const text = new TextDecoder().decode(resource.content);
  if (resource.resourceType === "json") {
    let json: unknown;
    try { json = JSON.parse(text); } catch { throw new Error("This URL identified itself as JSON, but its response could not be read as JSON."); }
    const source = new URL(resource.url);
    return { title: `JSON data · ${source.hostname}${source.pathname}`, records: recordsFromJson(json, resource.url, config), links: [], textChars: text.length, resourceType: "json" };
  }
  if (resource.resourceType === "csv") return { title: "CSV data", records: recordsFromCsv(text, resource.url, config), links: [], textChars: text.length, resourceType: "csv" };
  if (resource.resourceType === "xml") return { title: "XML data", records: xmlToRecords(text, resource.url, config), links: [], textChars: text.length, resourceType: "xml" };
  if (resource.resourceType === "text") return { title: "Text document", records: recordsFromText(text, resource.url, config, "text"), links: [], textChars: text.length, resourceType: "text" };
  let html = text;
  if (config.renderJavascript === "always" || config.renderJavascript === "auto" && shouldUseBrowserFallback(html)) html = await renderedHtml(resource.url, config) || html;
  const extracted = recordsFromHtml(html, resource.url, config);
  const title = compact(htmlText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""), 180);
  return { title, records: extracted.records, links: extracted.links, textChars: extracted.textChars, resourceType: "html" };
}

export async function extractPublicResource(source: string, options: Partial<ExtractorConfig> = {}, onProgress?: (progress: ExtractionProgress) => void): Promise<ExtractionResult> {
  const config: ExtractorConfig = {
    ...defaultExtractorConfig,
    ...options,
    maxPages: Math.max(1, Math.min(Number(options.maxPages ?? defaultExtractorConfig.maxPages) || defaultExtractorConfig.maxPages, 1_000)),
    maxDetailPages: Math.max(0, Math.min(Number(options.maxDetailPages ?? defaultExtractorConfig.maxDetailPages) || defaultExtractorConfig.maxDetailPages, 5_000)),
    maxPaginationPages: Math.max(0, Math.min(Number(options.maxPaginationPages ?? defaultExtractorConfig.maxPaginationPages) || defaultExtractorConfig.maxPaginationPages, 1_000)),
    maxContacts: Math.max(1, Math.min(Number(options.maxContacts ?? defaultExtractorConfig.maxContacts) || defaultExtractorConfig.maxContacts, 5_000)),
  };
  const root = normalizeUrl((await validatePublicUrl(source)).toString());
  // Website jobs use a real browser for HTML, while all non-HTML resources keep
  // the established HTTP/JSON/PDF extraction pipeline. Authenticated jobs skip
  // the preliminary HTTP read because the target may intentionally require login.
  if (config.browserAutomation) {
    let useBrowser = Boolean(config.authentication?.enabled);
    if (!useBrowser) {
      try { useBrowser = (await fetchPublicResource(root, config)).resourceType === "html"; }
      catch { useBrowser = true; }
    }
    if (useBrowser) return extractBrowserWebsiteResource(root, config, onProgress);
  }
  const stats: ExtractionStats = { pagesVisited: 0, detailPagesVisited: 0, listingsFound: 0, contacts: 0, records: 0, failedPages: 0, links: 0, emails: 0, phones: 0, textChars: 0 };
  const errors: CrawlError[] = []; const allRecords: GenericRecord[] = [];
  const visitedUrls = new Set<string>(); const queuedUrls = new Set<string>(); const parentRecords = new Map<string, GenericRecord[]>();
  const queue: CrawlTask[] = [{ url: root, depth: 0, kind: "root" }]; queuedUrls.add(root);
  let rootStatus = 200; let rootContentType = ""; let rootType: ResourceType = "unknown"; let rootTitle = ""; let paginationPages = 0;
  const emit = (stage: string) => onProgress?.({ stage, stats: progressStats(allRecords, stats) });
  emit("Analyzing source…");

  while (queue.length && stats.pagesVisited < config.maxPages) {
    const batch = queue.splice(0, Math.max(1, Math.min(config.concurrency, 10))).filter(task => !visitedUrls.has(task.url));
    if (!batch.length) continue;
    await Promise.all(batch.map(async task => {
      visitedUrls.add(task.url);
      try {
        const resource = await fetchPublicResource(task.url, config);
        if (!sameAllowedDomain(resource.url, root, config)) throw new Error("The redirect left the allowed domain.");
        const page = await parseFetchedResource(resource, config);
        stats.pagesVisited += 1; stats.textChars += page.textChars; stats.links += page.links.length;
        if (task.kind === "detail") stats.detailPagesVisited += 1;
        if (task.kind === "root") { rootStatus = resource.statusCode; rootContentType = resource.contentType; rootType = page.resourceType; rootTitle = page.title; }

        const parents = parentRecords.get(normalizeUrl(resource.url)) ?? [];
        if (parents.length) {
          const best = [...page.records].sort((left, right) => {
            const score = (record: GenericRecord) => (record.phone ? 100 : 0) + (record.email ? 20 : 0) + (record.address ? 10 : 0) + (record.price ? 8 : 0) + (record.title || record.name ? 5 : 0) + Object.keys(record.data).length;
            return score(right) - score(left);
          })[0] ?? null;
          if (best) parents.forEach(parent => Object.assign(parent, mergeRecords(parent, best)));
          else page.records.forEach(record => allRecords.push(record));
        } else page.records.forEach(record => allRecords.push(record));
        page.records.filter(record => Boolean(record.detailUrl)).forEach(record => {
          const key = normalizeUrl(record.detailUrl as string); const current = parentRecords.get(key) ?? []; current.push(record); parentRecords.set(key, current);
        });
        stats.listingsFound += page.records.filter(record => record.detailUrl && record.type !== "contact").length;
        emit(task.kind === "detail" ? `Opening detail pages ${stats.detailPagesVisited}/${Math.min(stats.listingsFound, config.maxDetailPages)}…` : `Found ${stats.listingsFound} listings`);

        page.links.forEach(link => {
          if (task.depth >= config.maxDepth || visitedUrls.has(link.url) || queuedUrls.has(link.url) || !sameAllowedDomain(link.url, root, config)) return;
          if (link.kind === "detail" && config.followDetailPages && stats.detailPagesVisited + queue.filter(item => item.kind === "detail").length < config.maxDetailPages) {
            queue.push({ url: link.url, depth: task.depth + 1, kind: "detail" }); queuedUrls.add(link.url);
          } else if (link.kind === "pagination" && config.followPagination && paginationPages < config.maxPaginationPages) {
            queue.push({ url: link.url, depth: task.depth + 1, kind: "pagination" }); queuedUrls.add(link.url); paginationPages += 1;
          }
        });
      } catch (error) {
        stats.pagesVisited += 1; stats.failedPages += 1;
        errors.push({ url: task.url, error: error instanceof Error ? error.message : "Unable to extract this page." });
        emit(`Skipped unavailable page (${stats.failedPages} failed)`);
      }
    }));
  }

  let records = deduplicateRecords(allRecords);
  if (!config.extractContacts) records = records.filter(record => record.type !== "contact");
  if (!config.extractListings) records = records.filter(record => record.type === "contact");
  // The invariant is enforced here as a final guard as well as at creation time.
  if (config.contactRequiresPhone) records = records.filter(record => record.type !== "contact" || Boolean(record.phone));
  const finalStats = progressStats(records, stats);
  const leads = records.map(record => leadFromRecord(record, config.defaultCountry)).filter((lead): lead is ScrapedLead => Boolean(lead));
  onProgress?.({ stage: `Records extracted: ${records.length}`, progress: 100, stats: finalStats });
  return { sourceUrl: root, title: rootTitle, fetchedAt: new Date().toISOString(), statusCode: rootStatus, contentType: rootContentType, resourceType: rootType, stats: finalStats, metrics: { records: finalStats.records, links: finalStats.links, contacts: finalStats.contacts, emails: finalStats.emails, phones: finalStats.phones, textChars: finalStats.textChars }, records, leads, errors };
}
