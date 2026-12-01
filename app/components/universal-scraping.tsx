"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { FiCheckCircle, FiChevronDown, FiCopy, FiDownload, FiExternalLink, FiFile, FiGlobe, FiHash, FiMail, FiPhoneCall, FiRefreshCw, FiUsers } from "react-icons/fi";
import { ScrapeAgentAssignmentModal } from "@/app/components/scrape-agent-assignment-modal";
import { ScrapeLiveIntelligence, type LiveLocation } from "@/app/components/scrape-live-intelligence";

type RecordType = "contact" | "business" | "property" | "car" | "product" | "service" | "classified" | "person" | "organization" | "directory-entry" | "generic";
type ExtractedRecord = { type: RecordType; title?: string | null; name?: string | null; description?: string | null; price?: string | number | null; address?: string | null; phone?: string | null; phoneOriginal?: string | null; email?: string | null; image?: string | null; sourceUrl: string; detailUrl?: string | null; data: Record<string, unknown> };
type ScrapedLead = { fullName: string; email: string; fax: string; phone: string; tel: string; address: string; country: string; sourceUrl?: string; detailUrl?: string; sellerProfileUrl?: string };
type CrawlStats = { pagesVisited: number; detailPagesVisited: number; listingsFound: number; contacts: number; records: number; failedPages: number; links: number; emails: number; phones: number; textChars: number };
type ScrapeResult = { sourceUrl: string; title: string; fetchedAt: string; statusCode: number; contentType: string; resourceType: string; stats: CrawlStats; records: ExtractedRecord[]; leads: ScrapedLead[]; errors: { url: string; status?: number; error: string }[]; stopped?: boolean };
type ExtractorOptions = { maxPages: number; maxDetailPages: number; maxContacts: number; followPagination: boolean; renderJavascript: "auto" | "always" };

const defaultOptions: ExtractorOptions = { maxPages: 1_000, maxDetailPages: 5_000, maxContacts: 5_000, followPagination: true, renderJavascript: "auto" };
const emptyStats: CrawlStats = { pagesVisited: 0, detailPagesVisited: 0, listingsFound: 0, contacts: 0, records: 0, failedPages: 0, links: 0, emails: 0, phones: 0, textChars: 0 };
const display = (value: string | number | null | undefined) => value === null || value === undefined || value === "" ? "—" : String(value);
const safeFilePart = (value: string) => value.toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "website-data";
const friendlyScrapeError = (value: string) => /abort|cancel/i.test(value) ? "Extraction stopped." : /OTP expired|OTP length/i.test(value) ? value : /unsupported_auth/i.test(value) ? "Sign-in interface could not be detected automatically. Try Auto mode or provide selectors in Advanced authentication options." : /captcha|required|mfa|otp/i.test(value) ? "Additional verification is required by this website." : /login_failed/i.test(value) ? "The website did not accept the supplied sign-in details." : /no_listings_found/i.test(value) ? "No listings were found on the target page." : /blocked/i.test(value) ? "The website blocked this browser session." : "Extraction interrupted. Review system diagnostics.";

function Link({ href, children }: { href?: string | null; children: React.ReactNode }) {
  return href ? <a href={href} target="_blank" rel="noreferrer">{children} <FiExternalLink aria-hidden="true" /></a> : <>—</>;
}

function Phone({ value, original }: { value?: string | null; original?: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <>—</>;
  const copy = async () => {
    await navigator.clipboard?.writeText(value).catch(() => undefined);
    setCopied(true); window.setTimeout(() => setCopied(false), 1_500);
  };
  return <span className="universal-phone"><a href={`tel:${value}`}>{value}</a>{original && original !== value ? <small title="Original value">{original}</small> : null}<button type="button" onClick={() => void copy()} title="Copy phone number"><FiCopy />{copied ? "Copied" : "Copy"}</button></span>;
}

function RecordsTable({ records, page, setPage }: { records: ExtractedRecord[]; page: number; setPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(records.length / 50));
  const activePage = Math.min(page, pages); const start = (activePage - 1) * 50;
  return <><div className="scraping-table-wrap universal-table"><table><thead><tr><th>Type</th><th>Name / Title</th><th>Phone</th><th>Email</th><th>Address</th><th>Price</th><th>Detail URL</th><th>Source URL</th><th>More</th></tr></thead><tbody>{records.length ? records.slice(start, start + 50).map((record, index) => <tr key={`${record.detailUrl ?? record.sourceUrl}-${record.phone ?? record.title ?? index}`}><td><span className={`scrape-type scrape-${record.type}`}>{record.type}</span></td><td><strong>{display(record.name ?? record.title)}</strong>{record.description ? <small className="universal-description">{record.description}</small> : null}</td><td><Phone value={record.phone} original={record.phoneOriginal} /></td><td>{record.email ? <a href={`mailto:${record.email}`}>{record.email}</a> : "—"}</td><td>{display(record.address)}</td><td>{display(record.price)}</td><td><Link href={record.detailUrl}>{record.detailUrl ? "Open" : "—"}</Link></td><td><Link href={record.sourceUrl}>Source</Link></td><td><details><summary>View More</summary><pre>{JSON.stringify(record.data, null, 2)}</pre></details></td></tr>) : <tr><td colSpan={9}><div className="scraping-contacts-empty">No public records were found in this resource.</div></td></tr>}</tbody></table></div>{records.length > 50 ? <footer className="scraping-pagination"><span>Showing {start + 1}–{Math.min(start + 50, records.length)} of {records.length.toLocaleString()}</span><div><button disabled={activePage === 1} onClick={() => setPage(activePage - 1)}>Previous</button><button className="active">{activePage}</button><button disabled={activePage === pages} onClick={() => setPage(activePage + 1)}>Next</button></div></footer> : null}</>;
}

function ContactsTable({ leads }: { leads: ScrapedLead[] }) {
  return <div className="scraping-table-wrap universal-table"><table className="scraping-contact-table"><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th>Seller profile</th><th>Detail URL</th><th>Source URL</th></tr></thead><tbody>{leads.length ? leads.map((lead, index) => <tr key={`${lead.phone}-${index}`}><td><strong>{display(lead.fullName)}</strong></td><td><Phone value={lead.phone} /></td><td>{lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "—"}</td><td>{display(lead.address)}</td><td><Link href={lead.sellerProfileUrl}>{lead.sellerProfileUrl ? "Profile" : "—"}</Link></td><td><Link href={lead.detailUrl}>{lead.detailUrl ? "Open" : "—"}</Link></td><td><Link href={lead.sourceUrl}>Source</Link></td></tr>) : <tr><td colSpan={7}><div className="scraping-contacts-empty">No phone-ready contacts were found. Listings without a valid telephone number remain in the records table.</div></td></tr>}</tbody></table></div>;
}

export function UniversalScraping({ onAction }: { onAction: (message: string) => void }) {
  const [url, setUrl] = useState(""); const [busy, setBusy] = useState(false); const [stage, setStage] = useState(""); const [progress, setProgress] = useState(0);
  const [stats, setStats] = useState<CrawlStats>(emptyStats); const [result, setResult] = useState<ScrapeResult | null>(null); const [tab, setTab] = useState<"records" | "contacts">("records"); const [page, setPage] = useState(1); const [assignOpen, setAssignOpen] = useState(false); const [advanced, setAdvanced] = useState(false); const [options, setOptions] = useState(defaultOptions);
  const [authenticationRequired, setAuthenticationRequired] = useState(false); const [authMode, setAuthMode] = useState<"auto" | "page" | "modal">("auto"); const [loginUrl, setLoginUrl] = useState(""); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [advancedAuth, setAdvancedAuth] = useState(false); const [authSelectors, setAuthSelectors] = useState({ openLogin: "", authMethodSelector: "", username: "", password: "", submit: "", authSuccess: "" });
  const [events, setEvents] = useState<string[]>([]); const [locations, setLocations] = useState<LiveLocation[]>([]); const [voiceEnabled, setVoiceEnabled] = useState(false); const voiceQueue = useRef<string[]>([]); const voiceActive = useRef(false);
  const [otpChallenge, setOtpChallenge] = useState<{ id: string; message: string; kind: "code" | "link" } | null>(null);
  const [otp, setOtp] = useState(""); const [otpSending, setOtpSending] = useState(false);
  const [preview, setPreview] = useState<{ url: string; image: string; capturedAt: string } | null>(null);
  const [elapsed, setElapsed] = useState(0); const [remaining, setRemaining] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const jobIdRef = useRef<string | null>(null); const [stopping, setStopping] = useState(false);
  const serviceRef = useRef<{ serviceUrl: string; token: string } | null>(null);
  const streamedRecordsRef = useRef<ExtractedRecord[]>([]);
  const latestStatsRef = useRef<CrawlStats>(emptyStats);
  const userStoppedRef = useRef(false);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { if (!busy) return; const timer = setInterval(() => setElapsed(value => value + 1000), 1000); return () => clearInterval(timer); }, [busy]);
  const duration = (ms: number) => { const seconds = Math.ceil(ms / 1000); return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, "0")).join(":"); };
  const stop = async () => {
    if (!abortRef.current || stopping) return;
    setStopping(true); setStage("Stopping and preserving completed ad contacts…");
    userStoppedRef.current = true;
    const service = serviceRef.current;
    if (service && jobIdRef.current) await fetch(`${service.serviceUrl}/v1/interactions`, { method: "POST", headers: { "Authorization": `Bearer ${service.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ id: jobIdRef.current, action: "cancel" }) }).catch(() => undefined);
    abortRef.current.abort("user_stop");
  };
  const submitOtp = async () => {
    if (!otpChallenge || !otp.trim() || otpSending) return;
    setOtpSending(true);
    try {
      const service = serviceRef.current;
      const response = await fetch(service ? `${service.serviceUrl}/v1/interactions` : "/api/admin/scraping/interaction", { method: "POST", headers: { ...(service ? { "Authorization": `Bearer ${service.token}` } : {}), "Content-Type": "application/json" }, body: JSON.stringify(service || otpChallenge.kind === "link" ? { id: otpChallenge.id, value: otp.trim() } : { id: otpChallenge.id, code: otp.trim() }) });
      if (!response.ok) throw new Error((await response.json()).message);
      setOtp(""); setOtpChallenge(null);
    } catch (error) { onAction(error instanceof Error ? error.message : "Unable to submit verification code."); }
    finally { setOtpSending(false); }
  };
  const addEvent = (value: string) => setEvents(current => [...current, value].slice(-40));
  useEffect(() => {
    if (!voiceEnabled || !stage || !("speechSynthesis" in window)) return;
    const key = stage.toLowerCase(); const phrase = key.includes("browser session") ? "Jarvis by Hasaan. Extraction sequence initiated." : key.includes("authentication required") ? "Authentication required. Establishing secure session." : key.includes("modal/interface") ? "Authentication interface identified." : key.includes("authentication successful") ? "Secure session established." : key.includes("returning to original") ? "Returning to target dataset." : key.includes("found ") && key.includes("listing") ? "Listing discovery complete. Processing targets." : key.includes("phone acquired") ? "Contact intelligence acquired." : key.includes("complete") ? "Extraction complete." : "";
    if (!phrase || voiceQueue.current.includes(phrase)) return; voiceQueue.current.push(phrase);
    const speakNext = () => { if (voiceActive.current || !voiceQueue.current.length) return; voiceActive.current = true; const utterance = new SpeechSynthesisUtterance(voiceQueue.current.shift()); utterance.rate = 0.9; utterance.pitch = 0.75; utterance.onend = utterance.onerror = () => { voiceActive.current = false; speakNext(); }; window.speechSynthesis.speak(utterance); };
    speakNext();
  }, [stage, voiceEnabled]);
  const tableRows = useMemo(() => result?.records.map(record => ({ Type: record.type, "Name / Title": record.name ?? record.title ?? "", Phone: record.phone ?? "", "Phone original": record.phoneOriginal ?? "", Email: record.email ?? "", Address: record.address ?? "", Price: record.price ?? "", "Detail URL": record.detailUrl ?? "", "Source URL": record.sourceUrl, "Extra data": JSON.stringify(record.data) })) ?? [], [result]);
  const start = async () => {
    if (!url.trim() || busy || authenticationRequired && !username.trim()) return;
    abortRef.current = new AbortController();
    setEvents([]); setLocations([]); setPreview(null); setOtpChallenge(null); setOtp(""); setElapsed(0); setRemaining(null); setStopping(false); jobIdRef.current = null;
    streamedRecordsRef.current = []; latestStatsRef.current = emptyStats; userStoppedRef.current = false;
    setBusy(true); setResult(null); setStats(emptyStats); setProgress(3); setStage("Preparing website job…"); setPage(1);
    try {
      const authentication = authenticationRequired ? { enabled: true, mode: authMode, loginUrl: loginUrl.trim() || undefined, username: username.trim(), password: password || undefined, selectors: Object.values(authSelectors).some(Boolean) ? Object.fromEntries(Object.entries(authSelectors).filter(([, value]) => value.trim())) : undefined } : undefined;
      const sessionResponse = await fetch("/api/admin/scraping/session", { method: "POST" });
      if (!sessionResponse.ok) throw new Error("Unable to authorize the scraping service.");
      const scraperSession = await sessionResponse.json() as { serviceUrl?: string; token?: string };
      serviceRef.current = scraperSession.serviceUrl && scraperSession.token ? { serviceUrl: scraperSession.serviceUrl, token: scraperSession.token } : null;
      const response = await fetch(serviceRef.current ? `${serviceRef.current.serviceUrl}/v1/scrape` : "/api/admin/scraping", { signal: abortRef.current.signal, method: "POST", headers: { ...(serviceRef.current ? { "Authorization": `Bearer ${serviceRef.current.token}` } : {}), "Content-Type": "application/json" }, body: JSON.stringify({ url: url.trim(), type: "website", maxPages: options.maxPages, maxContacts: options.maxContacts, authentication, config: options }) });
      if (!response.ok || !response.body) { const data = await response.json().catch(() => null); throw new Error(data?.message ?? "The scraping service could not be reached."); }
      let completed = false;
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let pending = "";
      while (true) {
        const { value, done } = await reader.read(); pending += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const lines = pending.split("\n"); pending = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line) as { type: "job_started" | "progress" | "listing_location" | "listing_record" | "complete" | "error" | "preview" | "otp_required" | "otp_resumed" | "auth_required" | "auth_resumed"; id?: string; kind?: "code" | "link"; url?: string; image?: string; capturedAt?: string; elapsedMs?: number; remainingMs?: number | null; progress?: number; stage?: string; stats?: CrawlStats; record?: ExtractedRecord; result?: ScrapeResult; message?: string; displayLocation?: string; latitude?: number; longitude?: number; accuracy?: LiveLocation["accuracy"] };
          if (event.type === "job_started" && event.id) jobIdRef.current = event.id;
          if (event.type === "preview" && event.image && event.url) setPreview({ url: event.url, image: event.image, capturedAt: event.capturedAt ?? "" });
          if ((event.type === "otp_required" || event.type === "auth_required") && event.id) { setOtp(""); setOtpChallenge({ id: event.id, kind: event.kind ?? "code", message: event.message ?? "Enter verification code" }); }
          if (event.type === "otp_resumed" || event.type === "auth_resumed") setOtpChallenge(null);
          if (event.elapsedMs !== undefined) setElapsed(event.elapsedMs);
          if (event.remainingMs !== undefined) setRemaining(event.remainingMs);
          if (event.type === "listing_location" && event.displayLocation && Number.isFinite(event.latitude) && Number.isFinite(event.longitude)) { const location = { displayLocation: event.displayLocation, latitude: event.latitude as number, longitude: event.longitude as number, accuracy: event.accuracy }; setLocations(current => current.some(item => item.latitude === location.latitude && item.longitude === location.longitude) ? current : [...current, location]); if (event.stage) addEvent(event.stage); }
          if (event.type === "listing_record" && event.record) { const key = event.record.detailUrl || `${event.record.sourceUrl}|${event.record.phone || event.record.title || ""}`; if (!streamedRecordsRef.current.some(record => (record.detailUrl || `${record.sourceUrl}|${record.phone || record.title || ""}`) === key)) streamedRecordsRef.current.push(event.record); }
          if (event.stats) { latestStatsRef.current = event.stats; setStats(event.stats); }
          if (event.type === "progress" && event.stage) addEvent(event.stage);
          if (event.type === "progress") { const nextProgress = event.progress ?? Math.min(94, Math.max(8, (event.stats?.pagesVisited ?? 0) * 3)); setProgress(current => Math.max(current, nextProgress)); setStage(event.stage ?? "Extracting…"); if (event.stats) setStats(event.stats); }
          if (event.type === "complete" && event.result) { completed = true; setResult(event.result); setStats(event.result.stats); setProgress(current => event.result?.stopped ? current : 100); setStage(event.result.stopped ? `Extraction stopped — ${event.result.leads.length} contacts preserved` : "Extraction complete"); setRemaining(event.result.stopped ? null : 0); addEvent(event.result.stopped ? "[SCRAPER] Stopped safely; partial contacts preserved" : "[SCRAPER] Extraction complete"); onAction(event.result.stopped ? `${event.result.leads.length} contacts preserved. You can download or assign them now.` : `${event.result.stats.records} records extracted from ${event.result.stats.pagesVisited} pages.`); }
          if (event.type === "error") throw new Error(event.message ?? "Unable to scrape this URL.");
        }
        if (done) break;
      }
      if (!completed) throw new Error("The browser stream disconnected before completion. Restart the extraction.");
    } catch (error) {
      if (userStoppedRef.current) {
        const records = streamedRecordsRef.current;
        const leads = records.filter(record => Boolean(record.phone)).map(record => ({ fullName: record.name || record.title || "", email: record.email || "", fax: "", phone: record.phone || "", tel: record.phone || "", address: record.address || "", country: "", sourceUrl: record.sourceUrl, detailUrl: record.detailUrl || undefined, sellerProfileUrl: typeof record.data?.sellerProfileUrl === "string" ? record.data.sellerProfileUrl : undefined }));
        const stats = { ...latestStatsRef.current, records: records.length, contacts: leads.length, phones: leads.length, emails: records.filter(record => Boolean(record.email)).length };
        const partial: ScrapeResult = { sourceUrl: url.trim(), title: "Stopped extraction", fetchedAt: new Date().toISOString(), statusCode: 200, contentType: "text/html", resourceType: "html", stats, records, leads, errors: [], stopped: true };
        setResult(partial); setStats(stats); setStage(`Extraction stopped — ${leads.length} contacts preserved`); setRemaining(null); addEvent("[SCRAPER] Stopped safely; partial contacts preserved"); onAction(`${leads.length} contacts preserved. You can download or assign them now.`);
      } else {
        const technical = error instanceof Error ? error.message : "Unable to scrape this URL."; const message = friendlyScrapeError(technical); setProgress(0); setStage(message); addEvent("[SCRAPER] " + technical); onAction(message);
      }
    }
    finally { setBusy(false); setStopping(false); jobIdRef.current = null; serviceRef.current = null; setOtpChallenge(null); setOtp(""); setPassword(""); abortRef.current = null; }
  };
  const download = (format: "csv" | "xlsx") => {
    if (!result) return;
    const book = XLSX.utils.book_new(); const sheet = XLSX.utils.json_to_sheet(tableRows); XLSX.utils.book_append_sheet(book, sheet, "Extracted records");
    const name = `scrape-${safeFilePart(result.sourceUrl)}.${format}`;
    if (format === "xlsx") XLSX.writeFile(book, name); else { const blob = new Blob(["\uFEFF", XLSX.utils.sheet_to_csv(sheet)], { type: "text/csv;charset=utf-8" }); const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = name; link.click(); URL.revokeObjectURL(link.href); }
    onAction(`${format.toUpperCase()} download started.`);
  };
  const cards = [[<FiGlobe key="pages" />, "Pages scanned", stats.pagesVisited], [<FiHash key="listings" />, "Listings found", stats.listingsFound], [<FiFile key="details" />, "Detail pages opened", stats.detailPagesVisited], [<FiPhoneCall key="contacts" />, "Contacts found", stats.contacts], [<FiUsers key="records" />, "Records extracted", stats.records], [<FiMail key="failed" />, "Failed pages", stats.failedPages]] as const;
  return <div className="scraping-workspace universal-scraping"><div className="admin-page-head"><div><p>DATA TOOLS</p><h1>Universal extractor</h1></div>{result ? <button className="admin-outline scraping-reset" onClick={() => { setResult(null); setStage(""); setProgress(0); setStats(emptyStats); }}><FiRefreshCw /> New extraction</button> : null}</div>
    <section className="admin-card scraping-card"><div className="card-heading"><div><h2>Extract website listings, documents, and APIs</h2><p>Website jobs use a normal browser session to open listing pages, reveal contact details, and keep every phone paired with its listing.</p></div><FiGlobe /></div><label className="scraping-url-field">Website URL<input type="url" value={url} onChange={event => setUrl(event.target.value)} onKeyDown={event => event.key === "Enter" && void start()} placeholder="https://example.com/properties-to-rent/london" disabled={busy} /></label><button className="universal-advanced-toggle" type="button" onClick={() => setAdvanced(open => !open)}>Crawl options <FiChevronDown /></button>{advanced ? <div className="universal-options"><label>Maximum result pages<input type="number" min="1" max="1000" value={options.maxPages} onChange={event => setOptions(current => ({ ...current, maxPages: Math.max(1, Math.min(1_000, Number(event.target.value) || 1)) }))} /></label><label>Maximum contacts<input type="number" min="1" max="5000" value={options.maxContacts} onChange={event => setOptions(current => ({ ...current, maxContacts: Math.max(1, Math.min(5_000, Number(event.target.value) || 1)) }))} /></label><label>Browser pages<select value={options.renderJavascript} onChange={event => setOptions(current => ({ ...current, renderJavascript: event.target.value as ExtractorOptions["renderJavascript"] }))}><option value="auto">Enabled</option><option value="always">Always use browser</option></select></label><label className="universal-check"><input type="checkbox" checked={options.followPagination} onChange={event => setOptions(current => ({ ...current, followPagination: event.target.checked }))} /> Follow pagination</label><label className="universal-check"><input type="checkbox" checked={authenticationRequired} onChange={event => setAuthenticationRequired(event.target.checked)} disabled={busy} /> Authentication required</label>{authenticationRequired ? <><label>Login URL (optional)<input type="url" value={loginUrl} onChange={event => setLoginUrl(event.target.value)} placeholder="https://example.com/login" disabled={busy} /></label><label>Username / email<input type="text" value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" disabled={busy} /></label><label>Password (optional for email OTP)<input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" disabled={busy} /></label></> : null}</div> : null}<div className="scraping-actions"><button className="admin-primary" disabled={!url.trim() || busy || authenticationRequired && !username.trim()} onClick={() => void start()}>{busy ? "Extracting…" : "Extract data"}</button>{result ? <span><FiCheckCircle /> Live result ready</span> : null}</div>{(busy || stage) ? <div className={`scraping-progress ${busy ? "working" : ""}`} aria-live="polite"><div><span>{stage}</span><b>{progress}%</b></div><i><em style={{ width: `${progress}%` }} /></i></div> : null}</section>
    {(busy || elapsed > 0) ? <section className="admin-card scrape-session-tools"><p><span className="scrape-digital-time">{duration(elapsed)}</span><span>{otpChallenge ? "Waiting for verification — estimate paused" : remaining === null ? "Remaining time: calculating after first contact" : `Estimated to ${options.maxContacts.toLocaleString()} contacts: ${duration(remaining)}`}</span></p><small>Timer format is HH:MM:SS. Stopping preserves every completed contact for download or assignment.</small>{busy ? <button type="button" className="admin-outline" disabled={stopping} onClick={() => void stop()}>{stopping ? "Stopping safely…" : "Stop & keep contacts"}</button> : null}</section> : null}
    {otpChallenge ? <section className="admin-card scrape-session-tools" aria-live="polite"><h3>{otpChallenge.kind === "link" ? "Sign-in link required" : "Verification code required"}</h3><p>{otpChallenge.message}</p><form onSubmit={event => { event.preventDefault(); void submitOtp(); }}><input type={otpChallenge.kind === "link" ? "url" : "text"} aria-label={otpChallenge.kind === "link" ? "Sign-in link" : "Verification code"} autoComplete={otpChallenge.kind === "link" ? "url" : "one-time-code"} value={otp} maxLength={otpChallenge.kind === "link" ? 4096 : 32} placeholder={otpChallenge.kind === "link" ? "https://..." : undefined} onChange={event => setOtp(event.target.value)} autoFocus /><button className="admin-primary" disabled={otpSending || !otp.trim()}>{otpSending ? "Submitting..." : otpChallenge.kind === "link" ? "Open link and continue" : "Submit code and continue"}</button></form></section> : null}
    {preview ? <section className="admin-card scrape-browser-preview"><h3>{busy ? "Live browser preview" : "Last browser view"}</h3><p>{preview.url}</p><small>Updated {new Date(preview.capturedAt).toLocaleTimeString()} | Form inputs are hidden</small>{/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={preview.image} alt="Current scraper browser page" /></section> : busy ? <section className="admin-card">Starting browser preview...</section> : null}
    {authenticationRequired ? <section className="admin-card scrape-auth-overrides"><div><p>AUTHENTICATION</p><h3>Sign-in method</h3><div className="scrape-auth-modes"><button type="button" className={authMode === "auto" ? "active" : ""} onClick={() => setAuthMode("auto")}>Auto</button><button type="button" className={authMode === "page" ? "active" : ""} onClick={() => setAuthMode("page")}>Login page</button><button type="button" className={authMode === "modal" ? "active" : ""} onClick={() => setAuthMode("modal")}>Popup / modal</button></div><p>Auto detects standard forms, SPA steps, same-site frames and popup windows. If a Login URL is supplied, it opens that page first, then returns to the original target in the same session.</p><button type="button" className="universal-advanced-toggle" onClick={() => setAdvancedAuth(value => !value)}>Advanced authentication options <FiChevronDown /></button>{advancedAuth ? <div className="scrape-auth-selector-grid">{(["openLogin", "authMethodSelector", "username", "password", "submit", "authSuccess"] as const).map(key => <label key={key}>{key.replace(/([A-Z])/g, " $1")} selector<input value={authSelectors[key]} onChange={event => setAuthSelectors(current => ({ ...current, [key]: event.target.value }))} placeholder="Optional CSS selector" /></label>)}</div> : null}</div></section> : null}
    {(busy || result || events.length) ? <><div className="scrape-live-actions"><button type="button" className={`admin-outline ${voiceEnabled ? "active" : ""}`} onClick={() => setVoiceEnabled(value => !value)}>🔊 Voice {voiceEnabled ? "ON" : "OFF"}</button></div><ScrapeLiveIntelligence active={busy} progress={progress} stats={stats} events={events} locations={locations} /><div className="scraping-kpis universal-kpis">{cards.map(([icon, label, value], index) => <section className={`scraping-kpi ${["purple", "blue", "green", "orange"][index % 4]}`} key={label}><span>{icon}</span><div><small>{label}</small><strong>{value.toLocaleString()}</strong><em>{label === "Failed pages" && value ? "Errors retained below" : "Live crawl total"}</em></div></section>)}</div></> : null}
    {result ? <><section className="admin-card scraping-result-head"><div><div className="scraping-source"><span><FiGlobe /></span><div><p>UNIVERSAL EXTRACTION · {result.resourceType.toUpperCase()}</p><h2>{result.title || "Untitled resource"}</h2><a href={result.sourceUrl} target="_blank" rel="noreferrer">{result.sourceUrl} <FiExternalLink /></a></div></div><small>HTTP {result.statusCode} · {new Date(result.fetchedAt).toLocaleString()}</small></div><div className="scraping-downloads"><strong><FiDownload /> Download data</strong><button onClick={() => download("xlsx")}>XLSX <em>Recommended</em></button><button onClick={() => download("csv")}>CSV</button><button className="scraping-assign-button" disabled={!result.leads.length} title={result.leads.length ? "Assign phone-ready contacts to an agent" : "No valid phones were found"} onClick={() => setAssignOpen(true)}><FiUsers /> Assign contacts</button></div></section>{assignOpen ? <ScrapeAgentAssignmentModal leads={result.leads} sourceUrl={result.sourceUrl} onClose={() => setAssignOpen(false)} onAssigned={onAction} /> : null}<section className="admin-card scraping-preview"><div className="card-heading"><div><h2>{tab === "records" ? "Structured records" : "Phone-ready contacts"}</h2><p>{tab === "records" ? "Listings without a valid phone are retained as records; only phone-ready contacts can be assigned." : "Contacts are created only when a valid, unmasked telephone number was obtained."}</p></div><div className="scraping-tabs"><button className={tab === "records" ? "active" : ""} onClick={() => { setTab("records"); setPage(1); }}>Records ({result.records.length.toLocaleString()})</button><button className={tab === "contacts" ? "active" : ""} onClick={() => { setTab("contacts"); setPage(1); }}>Contacts ({result.leads.length.toLocaleString()})</button></div></div>{tab === "records" ? <RecordsTable records={result.records} page={page} setPage={setPage} /> : <ContactsTable leads={result.leads} />}</section>{result.errors.length ? <section className="admin-card universal-errors"><h3>Listings not saved as contacts</h3><ul>{result.errors.map(error => <li key={`${error.url}-${error.error}`}><a href={error.url} target="_blank" rel="noreferrer">{error.url}</a><span>{error.error}</span></li>)}</ul></section> : null}</> : null}
  </div>;
}
