"use client";

import { useEffect, useMemo, useState } from "react";
import hotToast from "react-hot-toast";
import * as XLSX from "xlsx";
import { AdminSettings } from "@/app/components/admin-settings";
import { ScriptsManager } from "@/app/components/scripts-manager";
import { DocumentsLibrary } from "@/app/components/documents-library";
import { AiCredentials } from "@/app/components/ai-credentials";
import { AgentCredentialCell } from "@/app/components/agent-credential-cell";
import { LiveCalls } from "@/app/components/live-calls";
import { CallQueue, CallReports } from "@/app/components/call-archive-reports";
import { DashboardAnalytics } from "@/app/components/dashboard-analytics";
import { BpoManagement } from "@/app/components/bpo-management";
import { ScrapeAgentAssignmentModal } from "@/app/components/scrape-agent-assignment-modal";
import { UniversalScraping } from "@/app/components/universal-scraping";
import BpoQuickDial from "@/app/components/bpo-quick-dial";
import { FiActivity, FiArchive, FiBell, FiBriefcase, FiCheck, FiCheckCircle, FiChevronDown, FiChevronLeft, FiCode, FiDownload, FiExternalLink, FiFile, FiFileText, FiGlobe, FiHash, FiHeadphones, FiHome, FiLock, FiLogOut, FiMail, FiMenu, FiMoreHorizontal, FiPhoneCall, FiRefreshCw, FiSearch, FiSettings, FiTrash2, FiUpload, FiUserPlus, FiUsers, FiVolume2, FiVolumeX, FiX } from "react-icons/fi";

type Agent = { id: string; name: string; username: string; gender: string; accent: string; status: string; avatar_url?: string; call_limit_minutes: number; daily_call_limit: number; dialed_calls: number; total_leads: number; groq_credential_label?: string; telnyx_credential_label?: string };
type AdminProfile = { id?: string; name: string; username: string; email?: string; avatar_url?: string; admin_role?: string; permissions?: string[]; admin_permissions?: string[] };
type ToastKind = "success" | "error";
const nav = [{ id: "dashboard", label: "Dashboard", icon: FiHome }, { id: "quickdial", label: "Quick Dial", icon: FiPhoneCall }, { id: "agents", label: "Agents", icon: FiUsers }, { id: "bpo", label: "BPO", icon: FiBriefcase }, { id: "scraping", label: "Scraping", icon: FiGlobe }, { id: "scripts", label: "Scripts", icon: FiCode }, { id: "documents", label: "Documents", icon: FiFileText }, { id: "credentials", label: "AI Credentials", icon: FiLock }, { id: "live", label: "Live calls", icon: FiHeadphones }, { id: "reports", label: "Reports", icon: FiActivity }, { id: "settings", label: "Settings", icon: FiSettings }];

const windows1252: Record<number, number> = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };

function repairMojibake(value: string) {
  let repaired = value;
  for (let attempt = 0; attempt < 3 && /[ÃƒÆ’Ã†â€™ÃƒÆ’Ã‚Â¢]/.test(repaired); attempt += 1) {
    const bytes = Uint8Array.from([...repaired], char => windows1252[char.codePointAt(0) ?? 0] ?? (char.codePointAt(0) ?? 63));
    const decoded = new TextDecoder().decode(bytes);
    if (decoded === repaired) break;
    repaired = decoded;
  }
  return repaired;
}

function repairRenderedText(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  nodes.forEach(node => {
    const repaired = repairMojibake(node.nodeValue ?? "");
    if (repaired !== node.nodeValue) node.nodeValue = repaired;
  });
}

function conciseToastMessage(message: string) {
  const clean = message.replace(/\s+/g, " ").trim();
  if (clean.length <= 120) return clean;
  const shortened = clean.slice(0, 117);
  const lastSpace = shortened.lastIndexOf(" ");
  return `${shortened.slice(0, lastSpace > 80 ? lastSpace : 117)}…`;
}
const leads = [{ n: "Hassan Raza", a: "Ayesha ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ 09:42 AM", s: "Qualified", t: "12:18" }, { n: "Mariam Khan", a: "Hamza ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ 09:26 AM", s: "Follow-up", t: "06:47" }, { n: "Ali Ahmed", a: "Ayesha ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ 09:05 AM", s: "Interested", t: "08:24" }, { n: "Sana Iqbal", a: "Noor ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ 08:54 AM", s: "No answer", t: "00:35" }];

export function AdminControlCenter({ agents }: { agents: Agent[] }) {
  const [active, setActive] = useState("dashboard"); const [collapsed, setCollapsed] = useState(false); const [mobile, setMobile] = useState(false); const [sound, setSound] = useState(false); const [query, setQuery] = useState(""); const [toast, setToast] = useState(""); const [adminAccess, setAdminAccess] = useState<AdminProfile | null>(null); const [liveCount, setLiveCount] = useState(0);
  useEffect(() => { const sync = () => setSound(typeof window !== "undefined" && localStorage.getItem("admin-background-sound") === "true"); sync(); window.addEventListener("admin-background-sound-change", sync); return () => window.removeEventListener("admin-background-sound-change", sync); }, []);
  const openTab = (tab: string) => {
    if (!nav.some((item) => item.id === tab)) return;
    setActive(tab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url);
  };
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab && nav.some((item) => item.id === tab)) setActive(tab);
  }, []);
  useEffect(() => {
    const root = document.querySelector(".admin-shell");
    if (!root) return;
    repairRenderedText(root);
    const observer = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(repairRenderedText)));
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  });
  useEffect(() => { fetch("/api/auth/me?portal=admin").then(r => r.ok ? r.json() : null).then(d => { if (d?.agent) setAdminAccess(d.agent); }).catch(() => undefined); }, []);
  const notify = (message: string, kind?: ToastKind) => { if (sound && typeof window !== "undefined") { const c = new AudioContext(); const o = c.createOscillator(); o.frequency.value = 740; o.connect(c.destination); o.start(); o.stop(c.currentTime + .06); } const text = conciseToastMessage(message); const isError = kind === "error" || (kind !== "success" && /\b(?:no|not|unable|failed|error|invalid|already|cannot|missing)\b|could not/i.test(text)); const id = `admin-notice-${text.toLowerCase()}`; if (isError) hotToast.error(text, { id, duration: 2000 }); else hotToast.success(text, { id, duration: 2000 }); };
  const visibleNav = adminAccess?.admin_role === "SUPER_ADMIN" || !adminAccess ? nav : nav.filter(item => item.id === "settings" || (adminAccess.admin_permissions ?? adminAccess.permissions ?? []).includes(item.id)); const title = nav.find((item) => item.id === active)?.label ?? "Dashboard";
  useEffect(() => { if (adminAccess && adminAccess.admin_role !== "SUPER_ADMIN" && !visibleNav.some(item => item.id === active)) setActive(visibleNav[0]?.id ?? "settings"); }, [adminAccess, active, visibleNav]);
  useEffect(() => { if (!adminAccess || adminAccess.admin_role === "SUPER_ADMIN") return; document.querySelectorAll<HTMLElement>(".admin-sidebar nav button").forEach((button, index) => { button.style.display = visibleNav.some(item => item.id === nav[index]?.id) ? "" : "none"; }); }, [adminAccess, visibleNav]);
  return <div className="admin-shell">
    <aside className={`admin-sidebar ${collapsed ? "is-collapsed" : ""} ${mobile ? "mobile-open" : ""}`}><div className="admin-brand"><b aria-label="AI We Connect" /><img src="/logomax.png" width="95" height="42" alt="AI We Connect" title="" /><button onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}><FiChevronLeft /></button></div><p className="admin-label">CONTROL CENTER</p><nav>{nav.map((item) => { const Icon = item.icon; return <button key={item.id} title={collapsed ? item.label : undefined} data-tooltip={collapsed ? item.label : undefined} className={active === item.id ? "active" : ""} onClick={() => { openTab(item.id); setMobile(false); if (sound) notify(`${item.label} opened`); }}><Icon /><span>{item.label}</span>{item.id === "live" && liveCount > 0 && <em>{liveCount}</em>}</button>; })}</nav><div className="admin-profile"><span style={adminAccess?.avatar_url ? { backgroundImage: `url(${adminAccess.avatar_url})`, backgroundSize: "cover", backgroundPosition: "center", color: "transparent" } : undefined}>{adminAccess ? adminAccess.name.split(" ").map(x => x[0]).join("").slice(0, 2) : ""}</span><div><strong>{adminAccess?.name ?? "Loading…"}</strong><small>{adminAccess?.admin_role === "SUPER_ADMIN" ? "Super admin" : adminAccess?.admin_role ?? ""}</small></div></div></aside>
    <button className={`admin-sidebar-backdrop ${mobile ? "visible" : ""}`} aria-label="Close menu" onClick={() => setMobile(false)} />
    <main className="admin-main"><AdminHeader profile={adminAccess} title={title} query={query} setQuery={setQuery} sound={sound} setSound={setSound} mobile={mobile} setMobile={setMobile} notify={notify} openSettings={() => openTab("settings")} /><section className="admin-page">{active === "dashboard" && <DashboardAnalytics onAction={notify} />}{active === "quickdial" && <BpoQuickDial endpoint="/api/admin/quick-dial" adminMode />}{active === "agents" && <Agents agents={agents} query={query} setQuery={setQuery} onAction={notify} />}{active === "bpo" && <BpoManagement query={query} setQuery={setQuery} onAction={notify} />}{active === "scripts" && <Scripts agents={agents} onAction={notify} />}{active === "reports" && <Reports onAction={notify} />}{active === "live" && <LiveCalls onAction={notify} onLiveCount={setLiveCount} />}{active === "documents" && <Documents onAction={notify} />}{active === "credentials" && <AiCredentials onAction={notify} />}{active === "queue" && <Queue onAction={notify} />}{active === "scraping" && <Scraping onAction={notify} />}{active === "settings" && <Settings sound={sound} setSound={setSound} onAction={notify} onProfileUpdated={setAdminAccess} />}</section></main></div>;
}
type AdminNotification = { id: string; title: string; message: string; category: string; is_read: boolean; created_at: string };
function AdminHeader({ profile, title, query, setQuery, sound, setSound, mobile, setMobile, notify, openSettings }: { profile: AdminProfile | null; title: string; query: string; setQuery: (value: string) => void; sound: boolean; setSound: (value: boolean) => void; mobile: boolean; setMobile: (value: boolean) => void; notify: (message: string) => void; openSettings: () => void }) {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]); const [notificationOpen, setNotificationOpen] = useState(false); const [profileOpen, setProfileOpen] = useState(false); const [searchOpen, setSearchOpen] = useState(false); const [notificationTab, setNotificationTab] = useState<"unread" | "inbox" | "archived">("unread");
  useEffect(() => { fetch("/api/notifications?portal=admin").then(response => response.ok ? response.json() : null).then(data => { if (data?.notifications) setNotifications(data.notifications); }).catch(() => undefined); }, []);
  useEffect(() => {
    const avatar = document.querySelector<HTMLElement>(".admin-user > span");
    if (!avatar || !profile) return;
    avatar.style.backgroundImage = profile.avatar_url ? `url(${profile.avatar_url})` : "";
    avatar.style.backgroundSize = profile.avatar_url ? "cover" : "";
    avatar.style.backgroundPosition = profile.avatar_url ? "center" : "";
    avatar.style.color = profile.avatar_url ? "transparent" : "";
  }, [profile]);
  useEffect(() => { const dropdown = document.querySelector<HTMLElement>(".admin-notification-dropdown"); if (!dropdown) return; let tabs = dropdown.querySelector<HTMLElement>(".admin-notification-tabs"); if (!tabs) { tabs = document.createElement("div"); tabs.className = "admin-notification-tabs"; ["unread", "inbox", "archived"].forEach(name => { const button = document.createElement("button"); button.textContent = name; button.onclick = () => setNotificationTab(name as "unread" | "inbox" | "archived"); tabs!.appendChild(button); }); dropdown.querySelector(".admin-dropdown-heading")?.after(tabs); } [...tabs.children].forEach((button, index) => button.classList.toggle("active", ["unread", "inbox", "archived"][index] === notificationTab)); [...dropdown.querySelectorAll<HTMLElement>("article")].forEach((article, index) => { const item = notifications.slice(0, 5)[index]; article.style.display = item && (notificationTab === "unread" ? !item.is_read && item.category !== "ARCHIVED" : notificationTab === "archived" ? item.category === "ARCHIVED" : item.category !== "ARCHIVED") ? "flex" : "none"; }); }, [notificationOpen, notificationTab, notifications]);
  const updateNotification = async (id: string, action: "read" | "archive" | "unarchive" | "delete") => { const method = action === "delete" ? "DELETE" : "PATCH"; await fetch("/api/notifications", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, portal: "admin" }) }); setNotifications(items => action === "delete" ? items.filter(item => item.id !== id) : items.map(item => item.id === id ? { ...item, is_read: action === "read", category: action === "archive" ? "ARCHIVED" : action === "unarchive" ? "INBOX" : item.category } : item)); };
  const unread = notifications.some(item => !item.is_read);
  return <header className="admin-header"><div className="admin-mobile-brand"><b aria-label="AI We Connect" /><img src="/logomax.png" width="95" height="42" alt="AI We Connect" title="" /></div><button className="admin-menu" onClick={() => setMobile(!mobile)}><FiMenu /></button><div className="admin-crumb">Controler <span>/</span> <b>{title}</b></div><div className={`admin-search ${searchOpen ? "open" : ""}`}><FiSearch /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search calls, leads or documents" /><button aria-label="Close search" onClick={() => setSearchOpen(false)}><FiX /></button></div><div className="admin-actions"><button className="admin-search-toggle" aria-label="Search" onClick={() => setSearchOpen(!searchOpen)}><FiSearch /></button><button className={sound ? "sound-active" : ""} aria-label="Toggle sound" onClick={() => { setSound(!sound); notify(sound ? "Interface sound turned off" : "Interface sound turned on"); }}><FiVolume2 /></button><div className="admin-notification-wrap"><button className={unread ? "admin-notification unread" : "admin-notification"} aria-label="Notifications" onClick={() => { setNotificationOpen(!notificationOpen); setProfileOpen(false); }}><FiBell />{unread && <i />}</button>{notificationOpen && <div className="admin-notification-dropdown"><div className="admin-dropdown-heading"><strong>Notifications</strong><small>{notifications.filter(item => !item.is_read).length} unread</small></div>{notifications.length ? notifications.slice(0, 5).map(item => <article className={item.is_read ? "admin-notification-item" : "admin-notification-item unread-item"} key={item.id}><div><b>{item.title}</b><p>{item.message}</p></div><span>{!item.is_read && <button onClick={() => updateNotification(item.id, "read")} aria-label="Mark as read"><FiCheck /></button>}<button onClick={() => updateNotification(item.id, item.category === "ARCHIVED" ? "unarchive" : "archive")} aria-label="Archive notification"><FiArchive /></button><button onClick={() => updateNotification(item.id, "delete")} aria-label="Delete notification"><FiTrash2 /></button></span></article>) : <p className="admin-notification-empty">No activity yet.</p>}</div>}</div><div className="admin-profile-wrap"><button className="admin-user" onClick={() => { setProfileOpen(!profileOpen); setNotificationOpen(false); }} aria-label="Open admin profile">{profile ? <span>{profile.name.split(" ").map(item => item[0]).join("").slice(0, 2)}</span> : <span className="admin-avatar-skeleton" />}<FiChevronDown /></button>{profileOpen && <div className="admin-profile-dropdown">{profile ? <><strong>{profile.name}</strong><small>@{profile.username}</small></> : <div className="admin-profile-loading">Loading profile...</div>}<button onClick={() => { setProfileOpen(false); openSettings(); }}><FiSettings /> Settings</button><button onClick={() => fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ portal: "admin" }) }).then(() => window.location.assign("/controler/login"))}><FiLogOut /> Sign out</button></div>}</div></div></header>;
}
function Header({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) { return <div className="admin-page-head"><div><p>{eyebrow}</p><h1>{title}</h1></div>{children}</div>; }
function Dashboard({ onAction }: { onAction: (s: string) => void }) { return <><Header eyebrow="OVERVIEW" title="Good morning, Zafar"><button className="admin-primary" onClick={() => onAction("New agent form opened")}>+ Add agent</button></Header><div className="admin-stats"><Stat icon="ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬ÂÃƒÂ¢Ã¢â€šÂ¬Ã‚Â°" label="Total calls" value="1,248" trend="12.5%" /><Stat icon="ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬ÂÃƒâ€¦Ã¢â‚¬â„¢" label="Live calls" value="3" trend="Now" /><Stat icon="ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬ÂÃƒâ€šÃ‚Â·" label="Avg. call duration" value="07:42" trend="1.3%" /><Stat icon="ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ" label="Qualified leads" value="386" trend="8.2%" /></div><div className="admin-grid"><section className="admin-card chart-card"><div className="card-heading"><div><h2>Call performance</h2><p>Call volume over the past 7 days</p></div><button>Last 7 daysÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬â„¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾</button></div><div className="fake-chart"><svg viewBox="0 0 640 180" preserveAspectRatio="none"><path d="M0 135 C50 110 80 135 120 100 S195 125 235 70 S315 115 360 84 S440 100 485 45 S545 85 640 28" fill="none" stroke="#6674f5" strokeWidth="4" /><path d="M0 135 C50 110 80 135 120 100 S195 125 235 70 S315 115 360 84 S440 100 485 45 S545 85 640 28 L640 180 L0 180Z" fill="url(#g)"/><defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#6674f5" stopOpacity=".2"/><stop offset="1" stopColor="#6674f5" stopOpacity="0"/></linearGradient></defs></svg></div></section><section className="admin-card live-card"><div className="card-heading"><div><h2>Live right now</h2><p>Active agent conversations</p></div><span className="live-chip">ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬ÂÃƒâ€šÃ‚Â 3 LIVE</span></div><div className="live-agent"><span>AK</span><div><b>Ayesha Khan</b><small>Speaking with Hassan Raza</small></div><time>04:38</time></div><div className="waveform">ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¡ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¡ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€ Ã¢â‚¬â„¢</div><button className="admin-link" onClick={() => onAction("Live calls opened")}>View all live calls ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢</button></section></div><section className="admin-card admin-table-card"><div className="card-heading"><div><h2>Recent calls</h2><p>Latest activity across all agents</p></div><button className="admin-link" onClick={() => onAction("Call queue opened")}>View all</button></div><LeadTable /></section></> }
function Stat({ icon, label, value, trend }: { icon: string; label: string; value: string; trend: string }) { return <section className="admin-stat"><span>{icon}</span><p>{label}</p><strong>{value}</strong><small>ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã‹Å“ {trend} <i>vs last week</i></small></section>; }
function LeadTable() { return <div className="lead-table"><div className="lead-head"><span>LEAD</span><span>STATUS</span><span>DURATION</span><span /></div>{leads.map((lead) => <div className="lead-row" key={lead.n}><span className="lead-person"><i>{lead.n.split(" ").map(x => x[0]).join("")}</i><b>{lead.n}<small>{lead.a}</small></b></span><span className={`badge ${lead.s.toLowerCase().replace(" ", "-")}`}>{lead.s}</span><span>{lead.t}</span><button><FiMoreHorizontal /></button></div>)}</div>; }
function Agents({ agents: initialAgents, query, setQuery, onAction }: { agents: Agent[]; query: string; setQuery: (s: string) => void; onAction: (s: string) => void }) {
  const [agents, setAgents] = useState(initialAgents), [status, setStatus] = useState("ALL"), [edit, setEdit] = useState<Agent | null>(null), [creating, setCreating] = useState(false), [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => setAgents(initialAgents), [initialAgents]);
  const filtered = useMemo(() => agents.filter(a => (status === "ALL" || a.status === status) && `${a.name} ${a.username}`.toLowerCase().includes(query.toLowerCase())), [agents, status, query]);
  const totals = useMemo(() => ({ total: agents.length, approved: agents.filter(a => a.status === "APPROVED").length, calls: agents.reduce((x, a) => x + Number(a.dialed_calls || 0), 0), leads: agents.reduce((x, a) => x + Number(a.total_leads || 0), 0) }), [agents]);
  const exportRows = (format: "csv" | "xls" | "doc" | "pdf") => { const rows = [["Agent", "Username", "Dialed calls", "Total leads", "Status", "Call access"], ...filtered.map(a => [a.name, `@${a.username}`, a.dialed_calls, a.total_leads, a.status, a.call_limit_minutes || "Unlimited"])]; const csv = rows.map(row => row.map(v => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n"); const lines = rows.map(row => row.join(" | ")); const stream = lines.map((line, i) => `BT /F1 9 Tf 36 ${800 - i * 16} Td (${line.replace(/[\\()]/g, "\\$&")}) Tj ET`).join("\n"); const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>endobj\n4 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n5 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\ntrailer<</Root 1 0 R>>\n%%EOF`; const blob = new Blob([format === "pdf" ? pdf : format === "doc" ? `<html><body><h1>AI We Connect agents</h1><pre>${csv}</pre></body></html>` : csv], { type: format === "pdf" ? "application/pdf" : format === "doc" ? "application/msword" : "text/csv" }); const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = `agents.${format}`; a.click(); URL.revokeObjectURL(url); onAction(`${format.toUpperCase()} downloaded`); };
  useEffect(() => { const print = window.print; window.print = () => exportRows("pdf"); return () => { window.print = print; }; }, [filtered]);
  const save = async (agent: Agent, password: string) => { const response = await fetch("/api/admin/agents", { method: creating ? "POST" : "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...agent, password }) }); const data = await response.json(); if (!response.ok) throw new Error(data.message); setAgents(current => creating ? [data.agent, ...current] : current.map(a => a.id === data.agent.id ? data.agent : a)); setEdit(null); setCreating(false); onAction(data.message); };
  const approveAll = async () => { const ids = filtered.filter(a => a.status !== "APPROVED").map(a => a.id); if (!ids.length) return onAction("All displayed agents are already approved."); const response = await fetch("/api/admin/agents", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "bulk-approve", ids }) }); const data = await response.json(); if (!response.ok) return onAction(data.message ?? "Unable to approve agents."); const approved = new Set<string>(data.approvedIds); setAgents(current => current.map(a => approved.has(a.id) ? { ...a, status: "APPROVED" } : a)); onAction(data.message); };
  const blank: Agent = { id: "", name: "", username: "", gender: "OTHER", accent: "Professional", status: "PENDING", avatar_url: "", call_limit_minutes: 0, daily_call_limit: 25, dialed_calls: 0, total_leads: 0 };
  return <><Header eyebrow="TEAM MANAGEMENT" title="Agents"><span className="agent-head-actions"><button className="admin-outline bulk-approve" onClick={approveAll}><FiCheck /> Approve displayed</button><button className="admin-primary" onClick={() => { setCreating(true); setEdit(blank); }}><FiUserPlus /> Create agent</button></span></Header><div className="agent-kpis"><AgentKpi icon={<FiUsers />} label="Total agents" value={totals.total} color="purple" /><AgentKpi icon={<FiCheck />} label="Approved agents" value={totals.approved} color="green" /><AgentKpi icon={<FiPhoneCall />} label="Dialed calls" value={totals.calls} color="orange" /><AgentKpi icon={<FiActivity />} label="Total leads" value={totals.leads} color="blue" /></div><section className="admin-card"><div className="table-tools agent-tools"><label><FiSearch /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search agents..." /></label><select value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter by status"><option value="ALL">All statuses</option><option value="APPROVED">Approved</option><option value="PENDING">Pending</option><option value="REJECTED">Rejected</option><option value="SUSPENDED">Suspended</option></select><div className="agent-export"><button><FiDownload /> Export</button><div><button onClick={() => exportRows("csv")}>CSV</button><button onClick={() => exportRows("xls")}>Excel</button><button onClick={() => exportRows("doc")}>DOC</button><button onClick={() => window.print()}>PDF</button></div></div></div><div className="agents-table"><div className="agent-head agent-wide"><span>AGENT</span><span>DIALED CALLS</span><span>TOTAL LEADS</span><span>CALL ACCESS</span><span>AI CREDENTIALS</span><span>STATUS</span><span>ACTION</span></div>{filtered.length ? filtered.map(agent => <div className="agent-row agent-wide" key={agent.id}><span className="lead-person">{agent.avatar_url ? <img className="agent-avatar" src={agent.avatar_url} alt="" /> : <i>{agent.name.split(" ").map(x => x[0]).join("").slice(0, 2).toUpperCase()}</i>}<b>{agent.name}<small>@{agent.username}</small></b></span><span>{agent.dialed_calls}</span><span>{agent.total_leads}</span><span>{agent.call_limit_minutes ? `${agent.call_limit_minutes} min / call` : "Unlimited"}<small>{agent.daily_call_limit} calls/day</small></span><span><AgentCredentialCell agentId={agent.id} groqLabel={agent.groq_credential_label} telnyxLabel={agent.telnyx_credential_label}/></span><span className={`badge ${agent.status.toLowerCase()}`}>{agent.status}</span><button onClick={() => { setCreating(false); setEdit(agent); }} aria-label={`Edit ${agent.name}`}><FiMoreHorizontal /></button></div>) : <div className="empty-state">No agents match your search.</div>}</div></section>{edit && <AgentEditor agent={edit} creating={creating} save={save} close={() => { setEdit(null); setCreating(false); }} />}</>;
}
function AgentKpi({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: number; color: string }) { return <section className={`agent-kpi ${color}`}><span>{icon}</span><div><small>{label}</small><strong>{value.toLocaleString()}</strong></div></section>; }
function Scripts({ agents, onAction }: { agents: Agent[]; onAction: (s: string) => void }) { return <ScriptsManager agents={agents} onAction={onAction} />; }
function AgentEditor({ agent, creating, save, close }: { agent: Agent; creating: boolean; save: (a: Agent, password: string) => Promise<void>; close: () => void }) {
  const [form, setForm] = useState(agent), [password, setPassword] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false);
  const update = (key: keyof Agent, value: string) => setForm(x => ({ ...x, [key]: value }));
  const uploadAvatar = async (file?: File) => { if (!file) return; setUploading(true); setError(""); const data = new FormData(); data.append("avatar", file); try { const response = await fetch("/api/upload/avatar", { method: "POST", body: data }), result = await response.json(); if (!response.ok) throw new Error(result.message); update("avatar_url", result.url); } catch (e) { setError(e instanceof Error ? e.message : "Avatar upload failed."); } finally { setUploading(false); } };
  const submit = async (e: React.FormEvent) => { e.preventDefault(); if (creating && password.length < 8) return setError("Password must be at least 8 characters."); setBusy(true); try { await save({ ...form, call_limit_minutes: Number(form.call_limit_minutes), daily_call_limit: Number(form.daily_call_limit) }, password); } catch (e) { setError(e instanceof Error ? e.message : "Unable to save agent."); } finally { setBusy(false); } };
  return <div className="agent-modal-backdrop"><form className="agent-modal" onSubmit={submit}><header><div><p>{creating ? "NEW AGENT" : "AGENT SETTINGS"}</p><h2>{creating ? "Create agent" : `Edit ${agent.name}`}</h2></div><button type="button" onClick={close}><FiX /></button></header><div className="agent-form-grid"><label>Name<input value={form.name} onChange={e => update("name", e.target.value)} required /></label><label>Username<input value={form.username} onChange={e => update("username", e.target.value)} required /></label><label className="agent-avatar-upload">Avatar picture <span>{form.avatar_url && <img src={form.avatar_url} alt="Avatar preview" />}<input type="file" accept="image/*" onChange={e => uploadAvatar(e.target.files?.[0])} /><b>{uploading ? "Uploading..." : "Choose image"}</b></span></label><label>Password <small>{creating ? "" : "(leave blank to keep)"}</small><span className="password-field"><input type="password" value={password} required={creating} onChange={e => setPassword(e.target.value)} /><FiLock /></span></label><label>Gender<select value={form.gender} onChange={e => update("gender", e.target.value)}><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></select></label><label>Accent<input value={form.accent} onChange={e => update("accent", e.target.value)} required /></label><label>Status<select value={form.status} onChange={e => update("status", e.target.value)}><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="SUSPENDED">Suspended</option></select></label><label>Call minutes (0 = unlimited)<input type="number" min="0" value={form.call_limit_minutes} onChange={e => update("call_limit_minutes", e.target.value)} /></label><label>Daily call access<input type="number" min="1" value={form.daily_call_limit} onChange={e => update("daily_call_limit", e.target.value)} /></label></div>{error && <p className="agent-form-error">{error}</p>}<footer><button type="button" className="admin-outline" onClick={close}>Cancel</button><button className="admin-primary" disabled={busy || uploading}>{busy ? "Saving..." : creating ? "Create agent" : "Save changes"}</button></footer></form></div>;
}
function Reports({ onAction }: { onAction: (s: string) => void }) { return <><Header eyebrow="CALL INTELLIGENCE" title="Reports"><button className="admin-primary" onClick={() => onAction("CSV report downloaded")}>ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ Download report</button></Header><div className="admin-stats"><Stat icon="ÃƒÆ’Ã‚Â¢Ãƒâ€¹Ã…â€œÃƒâ€¦Ã‚Â½" label="Calls handled" value="1,248" trend="12.5%"/><Stat icon="ÃƒÆ’Ã‚Â¢Ãƒâ€¹Ã…â€œÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦" label="Connect rate" value="68.4%" trend="4.2%"/><Stat icon="ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ" label="Lead conversion" value="30.9%" trend="8.2%"/><Stat icon="ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬ÂÃƒâ€šÃ‚Â·" label="Total talk time" value="159h" trend="6.8%"/></div><section className="admin-card admin-table-card"><div className="card-heading"><div><h2>All call results</h2><p>Filter, search and export every lead outcome</p></div><button className="admin-link">25 rows ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬â„¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾</button></div><LeadTable /><div className="pagination"><span>Showing 1ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ4 of 1,248 calls</span><div><button>ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¹</button><button className="selected">1</button><button>2</button><button>3</button><button>ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Âº</button></div></div></section></> }
type LiveCall = { id: string; status: string; agent_name: string; agent_avatar: string; lead_name: string; lead_number: string; recording_url: string; summary: string; notes: string; created_at: string; answered_at?: string; ended_at?: string };
function Live({ onAction }: { onAction: (s: string) => void }) {
  const [calls, setCalls] = useState<LiveCall[]>([]), [busy, setBusy] = useState(false), [selected, setSelected] = useState<LiveCall | null>(null), [notes, setNotes] = useState(""), [summary, setSummary] = useState("");
  const load = async () => { const response = await fetch("/api/admin/calls", { cache: "no-store" }); const data = await response.json(); if (response.ok) setCalls(data.calls ?? []); };
  useEffect(() => { load(); const timer = window.setInterval(load, 5000); return () => window.clearInterval(timer); }, []);
  const command = async (body: object) => { setBusy(true); try { const response = await fetch("/api/admin/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), data = await response.json(); onAction(data.message); await load(); } catch { onAction("Unable to contact the call service."); } finally { setBusy(false); } };
  const open = (call: LiveCall) => { window.location.assign(`/controler/calls/${call.id}`); };
  const save = async () => { if (!selected) return; const response = await fetch("/api/admin/calls", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: selected.id, notes, summary }) }), data = await response.json(); onAction(data.message); if (response.ok) { setSelected(null); load(); } };
  const active = calls.filter(call => ["INITIATED", "RINGING", "ANSWERED"].includes(call.status));
  return <><Header eyebrow="REAL-TIME MONITORING" title="Live calls"><button className="admin-primary" disabled={busy} onClick={() => command({ action: "start-all" })}>{busy ? "Starting..." : "Start calls for all ready agents"}</button></Header><div className="admin-stats"><Stat icon="ÃƒÂ¢Ã‹Å“Ã…Â½" label="All calls" value={String(calls.length)} trend="Tracked"/><Stat icon="ÃƒÂ¢Ã¢â‚¬â€Ã‚Â" label="Live now" value={String(active.length)} trend="Auto-refresh"/><Stat icon="ÃƒÂ¢Ã…â€œÃ¢â‚¬Å“" label="Completed" value={String(calls.filter(call => call.status === "COMPLETED").length)} trend="Recorded"/><Stat icon="ÃƒÂ¢Ã¢â‚¬â€Ã…â€™" label="Needs setup" value="0" trend="Check start result"/></div><p className="muted">Calls refresh every 5 seconds. Click any card for the call log, recording, summary and notes.</p><div className="live-list">{calls.length ? calls.map(call => <section className="admin-card live-monitor live-call-card" key={call.id} onClick={() => open(call)} role="button" tabIndex={0} onKeyDown={event => event.key === "Enter" && open(call)}><div className="live-agent"><span>{call.agent_name.split(" ").map(part => part[0]).join("").slice(0,2)}</span><div><b>{call.agent_name}</b><small>{call.lead_name || call.lead_number || "Assigned lead"}</small></div><time>{call.status}</time></div><div className="waveform">ÃƒÂ¢Ã¢â‚¬â€œÃ‚ÂÃƒÂ¢Ã¢â‚¬â€œÃ†â€™ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â¦ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Å¡ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â ÃƒÂ¢Ã¢â‚¬â€œÃ†â€™ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â¡ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Å¡ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â¦ÃƒÂ¢Ã¢â‚¬â€œÃ†â€™ÃƒÂ¢Ã¢â‚¬â€œÃ‚ÂÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â¦ÃƒÂ¢Ã¢â‚¬â€œÃ†â€™ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Å¡ÃƒÂ¢Ã¢â‚¬â€œÃ¢â‚¬Â¡ÃƒÂ¢Ã¢â‚¬â€œÃ†â€™</div><p>{call.summary || (call.status === "ANSWERED" ? "Conversation in progress" : "Awaiting call event")}</p><div><button className="admin-outline" onClick={event => { event.stopPropagation(); command({ action: "record-start", id: call.id }); }} disabled={busy || call.status !== "ANSWERED"}>Record</button><button className="admin-link" onClick={event => { event.stopPropagation(); command({ action: "hangup", id: call.id }); }} disabled={busy || !active.includes(call)}>End call</button></div></section>) : <section className="admin-card"><p>No calls have started yet. Each approved agent needs a Telnyx credential, Connection ID and a lead sheet containing E.164 phone numbers.</p></section>}</div>{selected && <div className="agent-modal-backdrop" onMouseDown={() => setSelected(null)}><section className="agent-modal" onMouseDown={event => event.stopPropagation()}><header><div><p>CALL LOG</p><h2>{selected.agent_name} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ {selected.lead_name || selected.lead_number}</h2></div><button onClick={() => setSelected(null)}><FiX/></button></header><p>Status: <b>{selected.status}</b></p>{selected.recording_url ? <audio controls src={selected.recording_url} style={{ width: "100%" }} /> : <p className="muted">Recording will appear after Telnyx saves it.</p>}<label>Call summary<textarea value={summary} onChange={event => setSummary(event.target.value)} rows={3}/></label><label>Admin notes<textarea value={notes} onChange={event => setNotes(event.target.value)} rows={5}/></label><footer><button className="admin-outline" onClick={() => setSelected(null)}>Close</button><button className="admin-primary" onClick={save}>Save notes</button></footer></section></div>}</>;
}
function Documents({ onAction: _onAction }: { onAction: (s: string) => void }) { return <DocumentsLibrary />; }
function Queue({ onAction }: { onAction: (s: string) => void }) { return <><Header eyebrow="CALL ARCHIVE" title="Call queue"><button className="admin-primary" onClick={() => onAction("Call archive export downloaded")}>ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ Export archive</button></Header><section className="admin-card admin-table-card"><div className="card-heading"><div><h2>Past calls</h2><p>Recordings, notes, summaries and transcripts</p></div><button>All agentsÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬â„¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾</button></div><LeadTable /></section></> }
// @ts-expect-error Replace legacy mock screens with their database-backed implementations.
Reports = CallReports;
// @ts-expect-error Replace legacy mock screens with their database-backed implementations.
Queue = CallQueue;
type ScrapedRecord = { type: string; label: string; value: string };
type ScrapedLead = { fullName: string; email: string; fax: string; phone: string; tel: string; address: string; country: string };
type ScrapeResult = {
  sourceUrl: string;
  title: string;
  fetchedAt: string;
  statusCode: number;
  contentType: string;
  metrics: { records: number; links: number; contacts: number; emails: number; phones: number; textChars: number };
  records: ScrapedRecord[];
  leads: ScrapedLead[];
};

function ScrapingPreview({ result, leads, preview, setPreview, page, setPage }: { result: ScrapeResult; leads: ScrapedLead[]; preview: "leads" | "fields"; setPreview: (value: "leads" | "fields") => void; page: number; setPage: (value: number) => void }) {
  const previewCount = preview === "leads" ? leads.length : result.records.length;
  const totalPages = Math.max(1, Math.ceil(previewCount / 100));
  const activePage = Math.min(page, totalPages);
  const pageStart = (activePage - 1) * 100;
  const pageNumbers = Array.from({ length: Math.min(5, totalPages) }, (_, index) => Math.min(totalPages, Math.max(1, Math.min(activePage - 2, totalPages - 4)) + index));
  return <section className="admin-card scraping-preview"><div className="card-heading"><div><h2>{preview === "leads" ? "Extracted contacts" : "Extracted data preview"}</h2><p>{previewCount.toLocaleString()} {preview === "leads" ? "phone-ready contact records" : "fields"} from the requested source · {result.contentType || "HTML"}</p></div><div className="scraping-preview-tools"><div className="scraping-tabs"><button className={preview === "leads" ? "active" : ""} onClick={() => { setPreview("leads"); setPage(1); }}>Contacts ({leads.length.toLocaleString()})</button><button className={preview === "fields" ? "active" : ""} onClick={() => { setPreview("fields"); setPage(1); }}>All fields ({result.records.length.toLocaleString()})</button></div><span className="scraping-chip"><FiFile /> Download-ready</span></div></div><div className="scraping-table-wrap">{preview === "leads" ? <table className="scraping-contact-table"><thead><tr><th>Full name</th><th>Email</th><th>Fax</th><th>Phone</th><th>Tel</th><th>Address</th><th>Country</th></tr></thead><tbody>{leads.length ? leads.slice(pageStart, pageStart + 100).map((lead, index) => <tr key={`${lead.email}-${lead.phone}-${pageStart + index}`}><td><strong>{lead.fullName || "—"}</strong></td><td>{lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "—"}</td><td>{lead.fax || "—"}</td><td>{lead.phone || "—"}</td><td>{lead.tel || "—"}</td><td>{lead.address || "—"}</td><td>{lead.country || "—"}</td></tr>) : <tr><td colSpan={7}><div className="scraping-contacts-empty">No phone-ready contacts were found on this page.</div></td></tr>}</tbody></table> : <table><thead><tr><th>Type</th><th>Field</th><th>Value</th></tr></thead><tbody>{result.records.slice(pageStart, pageStart + 100).map((record, index) => <tr key={`${record.type}-${record.label}-${pageStart + index}`}><td><span className={`scrape-type scrape-${record.type.toLowerCase()}`}>{record.type}</span></td><td>{record.label}</td><td>{record.type === "Link" ? <a href={record.value} target="_blank" rel="noreferrer">{record.value}</a> : record.value}</td></tr>)}</tbody></table>}</div>{previewCount > 0 && <footer className="scraping-pagination"><span>Showing {pageStart + 1}–{Math.min(pageStart + 100, previewCount)} of {previewCount.toLocaleString()}</span><div><button disabled={activePage === 1} onClick={() => setPage(activePage - 1)}>Previous</button>{pageNumbers.map(number => <button className={number === activePage ? "active" : ""} key={number} onClick={() => setPage(number)}>{number}</button>)}<button disabled={activePage === totalPages} onClick={() => setPage(activePage + 1)}>Next</button></div></footer>}</section>;
}

const escapeExportHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
const safeFilePart = (value: string) => value.toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "website-data";
const saveBlob = (blob: Blob, name: string) => { const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = name; link.click(); window.setTimeout(() => URL.revokeObjectURL(link.href), 0); };
const pdfEscape = (value: string) => value.replace(/[\\()]/g, "\\$&").replace(/[^\x20-\x7e]/g, "?");

function LegacyScraping({ onAction }: { onAction: (s: string) => void }) {
  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScrapeResult | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<"leads" | "fields">("leads");
  const leads = result?.leads ?? [];

  const exportRows = () => result ? result.records.map(record => ({ Type: record.type, Field: record.label, Value: record.value, Source: result.sourceUrl, "Fetched at": new Date(result.fetchedAt).toLocaleString() })) : [];
  const leadRows = () => leads.map(lead => ({ "Full name": lead.fullName, Email: lead.email, Fax: lead.fax, Phone: lead.phone, Tel: lead.tel, Address: lead.address, Country: lead.country }));
  const download = (format: "csv" | "xlsx" | "doc" | "pdf") => {
    if (!result) return;
    const rawRows = exportRows(), contacts = leadRows(), rows = contacts.length ? contacts : rawRows, base = `scrape-${safeFilePart(result.sourceUrl)}`;
    if (format === "xlsx") {
      const book = XLSX.utils.book_new();
      if (contacts.length) {
        const contactSheet = XLSX.utils.json_to_sheet(contacts);
        contactSheet["!cols"] = [{ wch: 25 }, { wch: 30 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 58 }, { wch: 22 }];
        XLSX.utils.book_append_sheet(book, contactSheet, "Contacts");
      }
      if (!contacts.length) {
        const rawSheet = XLSX.utils.json_to_sheet(rawRows);
        rawSheet["!cols"] = [{ wch: 16 }, { wch: 42 }, { wch: 72 }, { wch: 40 }, { wch: 22 }];
        XLSX.utils.book_append_sheet(book, rawSheet, "Scraped data");
      }
      XLSX.writeFile(book, `${base}.xlsx`);
    } else if (format === "csv") {
      const csv = XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(rows));
      saveBlob(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), `${base}.csv`);
    } else if (format === "doc") {
      const table = rows.map(row => `<tr>${Object.values(row).map(value => `<td>${escapeExportHtml(String(value))}</td>`).join("")}</tr>`).join("");
      const headers = Object.keys(rows[0] ?? {}).map(column => `<th>${escapeExportHtml(column)}</th>`).join("");
      const document = `<html><head><meta charset="utf-8"><title>${escapeExportHtml(result.title)}</title></head><body><h1>${escapeExportHtml(result.title || "Website data")}</h1><p><b>Source:</b> ${escapeExportHtml(result.sourceUrl)}<br><b>Fetched:</b> ${escapeExportHtml(new Date(result.fetchedAt).toLocaleString())}</p><table border="1" cellspacing="0" cellpadding="6"><tr>${headers}</tr>${table}</table></body></html>`;
      saveBlob(new Blob([document], { type: "application/msword" }), `${base}.doc`);
    } else {
      const lines = [result.title || "Website data", `Source: ${result.sourceUrl}`, `Fetched: ${new Date(result.fetchedAt).toLocaleString()}`, "", ...rows.flatMap(row => [Object.entries(row).filter(([, value]) => value).map(([key, value]) => `${key}: ${String(value)}`).join(" | "), ""])].slice(0, 105);
      const pageCount = Math.max(1, Math.ceil(lines.length / 52));
      const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, index) => `${3 + index * 2} 0 R`).join(" ")}] /Count ${pageCount} >>`];
      for (let page = 0; page < pageCount; page += 1) {
        const pageLines = lines.slice(page * 52, (page + 1) * 52);
        const pageContent = pageLines.map((line, index) => `BT /F1 10 Tf 48 ${760 - index * 14} Td (${pdfEscape(line)}) Tj ET`).join("\n");
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${3 + pageCount * 2} 0 R >> >> /Contents ${4 + page * 2} 0 R >>`, `<< /Length ${pageContent.length} >>\nstream\n${pageContent}\nendstream`);
      }
      objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
      let pdf = "%PDF-1.4\n"; const offsets = [0];
      objects.forEach((object, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
      const startXref = pdf.length;
      pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF`;
      saveBlob(new Blob([pdf], { type: "application/pdf" }), `${base}.pdf`);
    }
    onAction(`${format.toUpperCase()} download started.`);
  };

  const start = async () => {
    if (!url.trim() || busy) return;
    setBusy(true); setProgress(2); setStage("Starting secure fetch…"); setResult(null);
    try {
      const response = await fetch("/api/admin/scraping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: url.trim() }) });
      if (!response.ok || !response.body) throw new Error("The scraping service could not be reached.");
      const reader = response.body.getReader(), decoder = new TextDecoder(); let pending = "";
      while (true) {
        const { value, done } = await reader.read();
        pending += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const lines = pending.split("\n"); pending = lines.pop() ?? "";
        lines.forEach(line => {
          if (!line) return;
          const event = JSON.parse(line) as { type: "progress" | "complete" | "error"; progress?: number; stage?: string; result?: ScrapeResult; message?: string };
          if (event.type === "progress") { setProgress(event.progress ?? 0); setStage(event.stage ?? "Processing…"); }
          if (event.type === "complete" && event.result) { setResult(event.result); setPage(1); setPreview("leads"); setProgress(100); setStage("Extraction complete"); onAction(`${event.result.metrics.records} records extracted from the live page.`); }
          if (event.type === "error") throw new Error(event.message ?? "Unable to scrape this URL.");
        });
        if (done) break;
      }
    } catch (error) {
      setStage(error instanceof Error ? error.message : "Unable to scrape this URL.");
      setProgress(0);
      onAction(error instanceof Error ? error.message : "Unable to scrape this URL.");
    } finally { setBusy(false); }
  };

  const cards = result ? [
    [<FiHash key="records" />, "Extracted fields", result.metrics.records.toLocaleString(), "All source fields", "purple"],
    [<FiUsers key="leads" />, "Contact profiles", result.metrics.contacts.toLocaleString(), "Phone-ready records", "blue"],
    [<FiMail key="emails" />, "Email addresses", result.metrics.emails.toLocaleString(), "Extracted emails", "green"],
    [<FiPhoneCall key="phones" />, "Phone numbers", result.metrics.phones.toLocaleString(), "Required for contacts", "orange"],
  ] as const : [];

  return <div className="scraping-workspace"><div className="admin-page-head"><div><p>DATA TOOLS</p><h1>Scrape data</h1></div>{result && <button className="admin-outline scraping-reset" onClick={() => { setResult(null); setPage(1); setPreview("leads"); setProgress(0); setStage(""); }}><FiRefreshCw /> New extraction</button>}</div>
    {result && <div className="scraping-kpis">{cards.map(([icon, label, value, note, tone]) => <section className={`scraping-kpi ${tone}`} key={label}><span>{icon}</span><div><small>{label}</small><strong>{value}</strong><em>{note}</em></div></section>)}</div>}
    <section className="admin-card scraping-card"><div className="card-heading"><div><h2>Extract public website or API data</h2><p>Enter a public page or JSON API URL. We collect website content, links, contact details and JSON fields.</p></div><FiGlobe /></div><label className="scraping-url-field">Website or API URL<input type="url" value={url} onChange={event => setUrl(event.target.value)} onKeyDown={event => event.key === "Enter" && void start()} placeholder="https://dummyjson.com/users?limit=0" disabled={busy} /></label><div className="scraping-actions"><button className="admin-primary" disabled={!url.trim() || busy} onClick={() => void start()}>{busy ? "Extracting…" : "Extract data"}</button>{result && <span><FiCheckCircle /> Live result ready</span>}</div>
      {(busy || stage) && <div className={`scraping-progress ${busy ? "working" : ""}`} aria-live="polite"><div><span>{stage}</span><b>{progress}%</b></div><i><em style={{ width: `${progress}%` }} /></i></div>}
    </section>
    {result && <><section className="admin-card scraping-result-head"><div><div className="scraping-source"><span><FiGlobe /></span><div><p>LIVE EXTRACTION</p><h2>{result.title || "Untitled page"}</h2><a href={result.sourceUrl} target="_blank" rel="noreferrer">{result.sourceUrl} <FiExternalLink /></a></div></div><small>HTTP {result.statusCode} · {new Date(result.fetchedAt).toLocaleString()}</small></div><div className="scraping-downloads"><strong><FiDownload /> Download data</strong><button onClick={() => download("xlsx")}>XLSX <em>Recommended</em></button><button onClick={() => download("csv")}>CSV <em>Recommended</em></button><button onClick={() => download("pdf")}>PDF</button><button onClick={() => download("doc")}><FiFileText /> DOC</button><button className="scraping-assign-button" disabled={!leads.length} title={leads.length ? "Assign this scraped lead sheet to an agent" : "This extraction has no phone-ready contacts"} onClick={() => setAssignOpen(true)}><FiUsers /> Assign to agent</button></div></section>
      {assignOpen && <ScrapeAgentAssignmentModal leads={leads} sourceUrl={result.sourceUrl} onClose={() => setAssignOpen(false)} onAssigned={onAction} />}
      <ScrapingPreview result={result} leads={leads} preview={preview} setPreview={setPreview} page={page} setPage={setPage} /></>}
  </div>;
}
function Scraping({ onAction }: { onAction: (s: string) => void }) { return <UniversalScraping onAction={onAction} />; }
function Settings({ onAction, onProfileUpdated }: { sound: boolean; setSound: (b: boolean) => void; onAction: (s: string) => void; onProfileUpdated: (profile: AdminProfile) => void }) { return <AdminSettings onAction={onAction} onProfileUpdated={onProfileUpdated} />; }

