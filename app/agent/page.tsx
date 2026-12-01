"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import logo from "@/public/logomax.png";
import { AgentLeadsDocsLoading as AgentLeadsDocsView } from "@/app/components/agent-leads-docs-loading";
import { AgentRecordings } from "@/app/components/agent-recordings";
import { AgentCallQueue } from "@/app/components/agent-call-queue";
import { AgentDashboard } from "@/app/components/agent-dashboard";
import {
  FiGrid,
  FiList,
  FiPhoneCall,
  FiPhone,
  FiClock,
  FiTarget,
  FiFileText,
  FiCode,
  FiDownload,
  FiMic,
  FiSettings,
  FiSearch,
  FiBell,
  FiChevronDown,
  FiChevronLeft,
  FiChevronsLeft,
  FiChevronsRight,
  FiLogOut,
  FiCheck,
  FiArchive,
  FiTrash2,
  FiX,
  FiSave,
  FiCamera,
  FiKey,
  FiUser,
  FiPlay,
  FiUsers,
  FiActivity,
  FiAlertCircle,
  FiCheckCircle,
  FiPhoneOutgoing,
  FiCalendar,
  FiLoader,
} from "react-icons/fi";

const nav = [
  ["Dashboard", "▦"],
  ["Call Dialer", "☎"],
  ["Call Queue", "☎"],
  ["Leads and Docs", "▤"],
  ["Recording", "◉"],
  ["Settings", "⚙"],
] as const;
const navIcons = {
  Dashboard: <FiGrid />,
  "Call Dialer": <FiPhoneOutgoing />,
  "Call Queue": <FiList />,
  "Leads and Docs": <FiFileText />,
  Recording: <FiMic />,
  Settings: <FiSettings />,
};
const calls = [
  [
    "Ava Mitchell",
    "+1 (415) 207-1843",
    "Interested",
    "11:42 AM",
    "04:18",
    "AM",
  ],
  ["James Wilson", "+44 20 7946 0382", "Follow-up", "10:15 AM", "07:31", "JW"],
  ["Sofia Khan", "+92 300 4482190", "Qualified", "09:48 AM", "03:52", "SK"],
  ["Liam Carter", "+1 (212) 555-0198", "No answer", "09:15 AM", "00:00", "LC"],
];
type Page = (typeof nav)[number][0];

export default function Home() {
  const [active, setActive] = useState<Page>("Dashboard"),
    [collapsed, setCollapsed] = useState(false),
    [mobile, setMobile] = useState(false),
    [sound, setSound] = useState(true),
    [searchOpen, setSearchOpen] = useState(false),
    [profileOpen, setProfileOpen] = useState(false),
    [query, setQuery] = useState(""),
    [notificationOpen, setNotificationOpen] = useState(false),
    [notificationTab, setNotificationTab] = useState<
      "Unread" | "Inbox" | "Archived"
    >("Unread"),
    [logoutOpen, setLogoutOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      title: string;
      message: string;
      category: string;
      is_read: boolean;
      created_at: string;
    }>
  >([]);
  const [profile, setProfile] = useState({
    name: "",
    username: "",
    gender: "OTHER",
    accent: "",
    avatar_url: "",
    status: "PENDING",
  });
  const [tabReady, setTabReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const toggleSidebarCollapsed = () => {
    if (window.matchMedia("(min-width: 681px)").matches)
      setCollapsed((current) => !current);
  };
  const playTone = (type: "click" | "success" = "click") => {
    if (!sound || typeof window === "undefined") return;
    try {
      const Context =
        window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Context) return;
      const context = new Context();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = type === "success" ? 660 : 420;
      gain.gain.setValueAtTime(0.045, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        context.currentTime + (type === "success" ? 0.16 : 0.07),
      );
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + (type === "success" ? 0.16 : 0.07));
    } catch {
      /* Browsers may block optional audio. */
    }
  };
  useEffect(() => {
    const slugToPage: Record<string, Page> = { dashboard: "Dashboard", dialer: "Call Dialer", queue: "Call Queue", leads: "Leads and Docs", recording: "Recording", settings: "Settings" };
    const saved = new URLSearchParams(window.location.search).get("tab") || window.sessionStorage.getItem("agent-active-tab") || "dashboard";
    setActive(slugToPage[saved] || "Dashboard");
    setTabReady(true);
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.agent) setProfile(data.agent);
      })
      .catch(() => undefined)
      .finally(() => setProfileLoading(false));
  }, []);
  useEffect(() => {
    if (!tabReady) return;
    const pageToSlug: Record<Page, string> = { Dashboard: "dashboard", "Call Dialer": "dialer", "Call Queue": "queue", "Leads and Docs": "leads", Recording: "recording", Settings: "settings" };
    const slug = pageToSlug[active];
    window.sessionStorage.setItem("agent-active-tab", slug);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", slug);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [active, tabReady]);
  useEffect(() => {
    const intercept = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest(".profile-dropdown button:last-child")) {
        event.preventDefault();
        event.stopPropagation();
        setProfileOpen(false);
        setLogoutOpen(true);
      }
    };
    document.addEventListener("click", intercept, true);
    return () => document.removeEventListener("click", intercept, true);
  }, []);
  useEffect(() => {
    const closeMenus = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!target.closest(".notification-dropdown, .notification"))
        setNotificationOpen(false);
      if (!target.closest(".profile-menu-wrap")) setProfileOpen(false);
    };
    document.addEventListener("mousedown", closeMenus);
    return () => document.removeEventListener("mousedown", closeMenus);
  }, []);
  useEffect(() => {
    fetch("/api/notifications")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (data) => data?.notifications && setNotifications(data.notifications),
      )
      .catch(() => undefined);
  }, []);
  return (
    <main className="app-shell agent-workspace min-h-screen">
      <aside
        className={`sidebar ${collapsed ? "collapsed" : ""} ${mobile ? "mobile-open" : ""}`}
      >
        <div className="brand">
          <div className="brand-mark">
            <span className="brand-text"></span>
          </div>
          {!collapsed && (
            <a href="/">
              <img
                className="brand-logo-image"
                src="/logomax.png"
                width="240"
                height="56"
                alt="AI We Connect"
                title=""
              />
            </a>
          )}
          <button
            className="sidebar-collapse-button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={(event) => {
              event.stopPropagation();
              toggleSidebarCollapsed();
            }}
            
          >
            <FiChevronLeft />
          </button>
        </div>
        <div className="workspace-label">{!collapsed && "WORKSPACE"}</div>
        <nav>
          {nav.slice(0, 5).map(([name, icon]) => (
            <button
              title={name}
              key={name}
              onClick={() => {
                playTone();
                setActive(name);
                setMobile(false);
              }}
              className={`nav-item ${active === name ? "selected" : ""}`}
            >
              <i>{navIcons[name]}</i>
              {!collapsed && <span>{name}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            title="Settings"
            onClick={() => {
              playTone();
              setActive("Settings");
              setMobile(false);
            }}
            className={`nav-item ${active === "Settings" ? "selected" : ""}`}
          >
            <i>{navIcons.Settings}</i>
            {!collapsed && <span>Settings</span>}
          </button>
          <div className="agent-mini">
            {profileLoading ? (
              <ProfileSkeleton compact={collapsed} />
            ) : (
              <>
                <AgentAvatar profile={profile} />
                {!collapsed && (
                  <div>
                    <strong>{profile.name}</strong>
                    <small>{profile.username}</small>
                  </div>
                )}
                <span className="online-dot" />
              </>
            )}
          </div>
        </div>
      </aside>
      <section className="content">
        <header className="topbar sticky top-0 z-10">
          <a href="/">
            <img
              className="mobile-header-logo"
              src="/logomax.png"
              width="120"
              height="50"
              alt="AI We Connect"
              title=""
            />
          </a>
          <button className={`hamburger ${mobile ? "is-open" : ""}`} onClick={() => setMobile(!mobile)}>
            ☰
          </button>
          <div className="crumb">
            <span>Agent</span>
            <em>/</em>
            <strong>{active}</strong>
          </div>
          <div
            className={`global-search ${searchOpen ? "mobile-search-open" : ""}`}
          >
            <FiSearch />
            <input
              autoFocus={searchOpen}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search calls, leads or documents"
            />
            <button
              className="mobile-search-close"
              aria-label="Close search"
              onClick={() => setSearchOpen(false)}
            >
              <FiX />
            </button>
          </div>
          <div className="top-actions">
            <button
              className="mobile-search-button"
              aria-label="Search"
              onClick={() => {
                playTone();
                setSearchOpen(true);
                setNotificationOpen(false);
                setProfileOpen(false);
              }}
            >
              <FiSearch />
            </button>
            <button
              className={`round-button ${sound ? "sound-on" : ""}`}
              onClick={() => {
                setSound(!sound);
                playTone();
              }}
            >
              {sound ? "♬" : "♩"}
            </button>
            <button
              className={`notification ${notifications.some((item) => !item.is_read) ? "unread" : ""}`}
              aria-label="Notifications"
              onClick={() => {
                playTone();
                setNotificationOpen(!notificationOpen);
                setProfileOpen(false);
              }}
            >
              <FiBell />
              ♢<span />
            </button>
            {notificationOpen && (
              <ActionableNotificationDropdown
                notifications={notifications}
                tab={notificationTab}
                setTab={setNotificationTab}
                setNotifications={setNotifications}
              />
            )}
            <div className="profile-menu-wrap">
              {profileLoading ? (
                <ProfileSkeleton />
              ) : (
                <>
                  <button
                    className="profile-trigger"
                    onClick={() => {
                      playTone();
                      setProfileOpen(!profileOpen);
                    }}
                  >
                    <AgentAvatar profile={profile} />
                  </button>
                  {profileOpen && (
                    <div className="profile-dropdown">
                      <strong>{profile.name}</strong>
                      <small>@{profile.username}</small>
                      <span>{profile.accent} voice</span>
                      <button
                        onClick={() => {
                          playTone();
                          setActive("Settings");
                          setProfileOpen(false);
                        }}
                      >
                        <FiSettings /> Settings
                      </button>
                      <button
                        onClick={() =>
                          fetch("/api/auth/logout", {
                            method: "POST",
                            credentials: "include",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ portal: "agent" }),
                          }).then(() => window.location.replace("/login"))
                        }
                      >
                        <FiLogOut /> Sign out
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="top-agent">
              <AgentAvatar profile={profile} />
              <div>
                <strong>{profile.name}</strong>
                <small>{profile.accent}</small>
              </div>
              <span>⌄</span>
            </div>
          </div>
        </header>
        <div className="agent-page-scroll" key={active}>
        {active === "Dashboard" ? (
          <AgentDashboard
            setActive={setActive}
            profile={profile}
          />
        ) : active === "Call Dialer" ? (
          <CallDialerPage profile={profile} loading={profileLoading} />
        ) : active === "Settings" ? (
          <SettingsPage
            profile={profile}
            loading={profileLoading}
            onSaved={setProfile}
          />
        ) : (
          <SubPage page={active} />
        )}
        </div>
      </section>
      {logoutOpen && (
        <LogoutModal
          onCancel={() => setLogoutOpen(false)}
          onConfirm={() =>
            fetch("/api/auth/logout", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ portal: "agent" }),
            }).then(() => window.location.replace("/login"))
          }
        />
      )}
      {mobile && (
        <button
          className="sidebar-backdrop"
          aria-label="Close menu"
          onClick={() => setMobile(false)}
        />
      )}
    </main>
  );
}

function ProfileSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`profile-skeleton ${compact ? "compact" : ""}`}
      aria-label="Loading profile"
    >
      <i />
      <span>
        <b />
        <small />
      </span>
    </div>
  );
}

function AgentAvatar({ profile }: { profile: AgentProfile }) {
  const initials =
    profile.name
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "M7";
  return (
    <div className="avatar purple">
      {profile.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials}
    </div>
  );
}

function RealNotificationDropdown({
  notifications,
  tab,
  setTab,
}: {
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    category: string;
    is_read: boolean;
    created_at: string;
  }>;
  tab: "Unread" | "Inbox" | "Archived";
  setTab: (tab: "Unread" | "Inbox" | "Archived") => void;
}) {
  const visible = notifications.filter((item) =>
    tab === "Unread"
      ? !item.is_read
      : tab === "Archived"
        ? item.category === "ARCHIVED"
        : item.category !== "ARCHIVED",
  );
  return (
    <div className="notification-dropdown">
      <div className="notification-head">
        <strong>Notifications</strong>
        <span>
          {notifications.filter((item) => !item.is_read).length} unread
        </span>
      </div>
      <div className="notification-tabs">
        {(["Unread", "Inbox", "Archived"] as const).map((item) => (
          <button
            key={item}
            className={tab === item ? "active" : ""}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="notification-list">
        {visible.length ? (
          visible.map((item) => (
            <article key={item.id}>
              <i className={!item.is_read ? "unread-dot" : ""} />
              <div>
                <strong>{item.title}</strong>
                <p>{item.message}</p>
                <small>{new Date(item.created_at).toLocaleString()}</small>
              </div>
            </article>
          ))
        ) : (
          <div className="notification-empty">
            No {tab.toLowerCase()} activity yet.
          </div>
        )}
      </div>
    </div>
  );
}

function ActionableNotificationDropdown({
  notifications,
  tab,
  setTab,
  setNotifications,
}: {
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    category: string;
    is_read: boolean;
    created_at: string;
  }>;
  tab: "Unread" | "Inbox" | "Archived";
  setTab: (tab: "Unread" | "Inbox" | "Archived") => void;
  setNotifications: React.Dispatch<
    React.SetStateAction<
      Array<{
        id: string;
        title: string;
        message: string;
        category: string;
        is_read: boolean;
        created_at: string;
      }>
    >
  >;
}) {
  const visible = notifications.filter((item) =>
    tab === "Unread"
      ? !item.is_read
      : tab === "Archived"
        ? item.category === "ARCHIVED"
        : item.category !== "ARCHIVED",
  );
  const update = async (
    id: string,
    action: "read" | "archive" | "unarchive" | "delete",
  ) => {
    const response = await fetch("/api/notifications", {
      method: action === "delete" ? "DELETE" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    if (!response.ok) return;
    if (action === "delete")
      setNotifications((current) => current.filter((item) => item.id !== id));
    else
      setNotifications((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                is_read: action === "read" ? true : item.is_read,
                category:
                  action === "archive"
                    ? "ARCHIVED"
                    : action === "unarchive"
                      ? "INBOX"
                      : item.category,
              }
            : item,
        ),
      );
  };
  return (
    <div className="notification-dropdown">
      <div className="notification-head">
        <strong>Notifications</strong>
        <span>
          {notifications.filter((item) => !item.is_read).length} unread
        </span>
      </div>
      <div className="notification-tabs">
        {(["Unread", "Inbox", "Archived"] as const).map((item) => (
          <button
            key={item}
            className={tab === item ? "active" : ""}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="notification-list">
        {visible.length ? (
          visible.map((item) => (
            <article
              key={item.id}
              className={!item.is_read ? "is-unread" : ""}
              onClick={() => !item.is_read && update(item.id, "read")}
            >
              <i className={!item.is_read ? "unread-dot" : ""} />
              <div>
                <strong>{item.title}</strong>
                <p>{item.message}</p>
                <small>{new Date(item.created_at).toLocaleString()}</small>
                <div className="notification-actions">
                  {!item.is_read && (
                    <button
                      title="Mark as read"
                      aria-label="Mark as read"
                      onClick={(event) => {
                        event.stopPropagation();
                        update(item.id, "read");
                      }}
                    >
                      <FiCheck />
                    </button>
                  )}
                  <button
                    title={
                      item.category === "ARCHIVED" ? "Move to inbox" : "Archive"
                    }
                    aria-label={
                      item.category === "ARCHIVED" ? "Move to inbox" : "Archive"
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      update(
                        item.id,
                        item.category === "ARCHIVED" ? "unarchive" : "archive",
                      );
                    }}
                  >
                    <FiArchive />
                  </button>
                  <button
                    title="Delete notification"
                    aria-label="Delete notification"
                    onClick={(event) => {
                      event.stopPropagation();
                      update(item.id, "delete");
                    }}
                  >
                    <FiTrash2 />
                  </button>
                </div>
              </div>
            </article>
          ))
        ) : (
          <div className="notification-empty">
            No {tab.toLowerCase()} activity yet.
          </div>
        )}
      </div>
    </div>
  );
}

function LogoutModal({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="logout-modal">
        <div className="modal-icon">
          <FiLogOut />
        </div>
        <h2>Sign out of AI We Connect?</h2>
        <p>Your current agent session will be closed on this device.</p>
        <div>
          <button className="modal-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button className="modal-confirm" onClick={onConfirm}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

function Dashboard({
  setActive,
  profile,
  loading,
}: {
  setActive: (p: Page) => void;
  profile: { name: string };
  loading: boolean;
}) {
  return (
    <div className="page">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">TUESDAY, 18 AUGUST</p>
          <h1>
            Good morning, {profile.name.split(" ")[0]} <span>✦</span>
          </h1>
          <p className="muted">
            Here&apos;s how your AI agent is performing today.
          </p>
        </div>
        <button className="primary-btn" onClick={() => setActive("Call Queue")}>
          <span>◷</span> History
        </button>
      </div>
      <div className="stats-grid">
        <Stat
          icon="☎"
          title="Calls today"
          value="32"
          trend="12.5%"
          note="vs. yesterday"
          color="blue"
        />
        <Stat
          icon="✦"
          title="Qualified leads"
          value="14"
          trend="8.2%"
          note="of 32 calls"
          color="violet"
        />
        <Stat
          icon="◴"
          title="Talk time"
          value="2h 48m"
          trend="18.4%"
          note="vs. yesterday"
          color="orange"
        />
        <Stat
          icon="◎"
          title="Conversion rate"
          value="43.7%"
          trend="5.3%"
          note="this week"
          color="green"
        />
      </div>
      <div className="dashboard-grid">
        <section className="panel performance">
          <div className="panel-head">
            <div>
              <h2>Call performance</h2>
              <p>Call activity over the last 7 days</p>
            </div>
            <button className="period">Last 7 days ⌄</button>
          </div>
          <div className="chart">
            <div className="chart-labels">
              <span>40</span>
              <span>30</span>
              <span>20</span>
              <span>10</span>
              <span>0</span>
            </div>
            <div className="chart-area">
              <div className="chart-lines" />
              <svg viewBox="0 0 700 180" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor="#5965f2" stopOpacity=".28" />
                    <stop offset="1" stopColor="#5965f2" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0,150 C45,134 65,142 100,123 S158,82 200,99 S250,115 300,75 S355,89 400,59 S456,33 500,68 S554,95 600,55 S655,26 700,20 V180 H0Z"
                  fill="url(#fill)"
                />
                <path
                  d="M0,150 C45,134 65,142 100,123 S158,82 200,99 S250,115 300,75 S355,89 400,59 S456,33 500,68 S554,95 600,55 S655,26 700,20"
                  fill="none"
                  stroke="#6974fa"
                  strokeWidth="3"
                />
              </svg>
              <div className="chart-days">
                <span>Mon</span>
                <span>Tue</span>
                <span>Wed</span>
                <span>Thu</span>
                <span>Fri</span>
                <span>Sat</span>
                <span>Sun</span>
              </div>
            </div>
          </div>
          <div className="legend">
            <span>
              <i className="legend-dot" /> Total calls
            </span>
            <span className="light">• Successful calls</span>
          </div>
        </section>
        <section className="panel live-card">
          <div className="panel-head">
            <div>
              <h2>Live call</h2>
              <p>Current conversation</p>
            </div>
            <span className="live-pill">
              <i /> LIVE
            </span>
          </div>
          <div className="live-person">
            <div className="person-avatar">AM</div>
            <div>
              <h3>Alex Morgan</h3>
              <p>+1 (415) 207-1843</p>
            </div>
            <div className="duration">02:47</div>
          </div>
          <div className="wave">▂▅▃▆▇▃▅▂▆▃▇▅▂▆▃▅▇▃▂▆▅▃▇▂▅▆▃▇▅▂</div>
          <div className="live-status">
            <span>
              <i className="pulse" /> AI Agent is speaking
            </span>
            <button onClick={() => setActive("Call Queue")}>View call →</button>
          </div>
        </section>
      </div>
      <section className="panel recent">
        <div className="panel-head">
          <div>
            <h2>Recent calls</h2>
            <p>Your latest call activity</p>
          </div>
          <button
            className="text-button"
            onClick={() => setActive("Call Queue")}
          >
            View all →
          </button>
        </div>
        <div className="call-list">
          {calls.map(([name, phone, status, time, length, initials]) => (
            <div className="call-row" key={name}>
              <div className="avatar call-avatar">{initials}</div>
              <div className="call-name">
                <strong>{name}</strong>
                <span>{phone}</span>
              </div>
              <span
                className={`status ${status.toLowerCase().replace(" ", "-")}`}
              >
                {status}
              </span>
              <span className="call-time">{time}</span>
              <span className="call-length">{length}</span>
              <button className="more">•••</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Stat(p: {
  icon: string;
  title: string;
  value: string;
  trend: string;
  note: string;
  color: string;
}) {
  return (
    <section className="stat-card">
      <div className={`stat-icon ${p.color}`}>{p.icon}</div>
      <p>{p.title}</p>
      <div className="stat-value">{p.value}</div>
      <div className="trend">
        ↗ {p.trend} <span>{p.note}</span>
      </div>
    </section>
  );
}

type AgentProfile = {
  name: string;
  username: string;
  gender: string;
  accent: string;
  avatar_url: string;
  status: string;
};
function SettingsPage({
  profile,
  loading,
  onSaved,
}: {
  profile: AgentProfile;
  loading: boolean;
  onSaved: React.Dispatch<React.SetStateAction<AgentProfile>>;
}) {
  const [form, setForm] = useState<AgentProfile>(profile);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => setForm(profile), [profile]);
  const initials =
    form.name
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "M7";
  const set = (field: keyof AgentProfile, value: string) =>
    setForm((current) => ({ ...current, [field]: value }));
  const save = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          currentPassword,
          newPassword: newPassword || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      onSaved(data.agent);
      setForm(data.agent);
      setCurrentPassword("");
      setNewPassword("");
      setMessage(data.message);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save your profile.",
      );
    } finally {
      setBusy(false);
    }
  };
  const uploadAvatar = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const body = new FormData();
      body.append("avatar", file);
      const response = await fetch("/api/upload/avatar", {
        method: "POST",
        body,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      const next = { ...form, avatar_url: data.url };
      setForm(next);
      const response2 = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const data2 = await response2.json();
      if (!response2.ok) throw new Error(data2.message);
      onSaved(data2.agent);
      setForm(data2.agent);
      setMessage("Avatar uploaded to Cloudinary and saved.");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Avatar upload failed.",
      );
    } finally {
      setUploading(false);
    }
  };
  const fieldSave = () => save();
  if (loading)
    return (
      <div className="settings-page">
        <div className="settings-skeleton heading" />
        <div className="settings-layout">
          <div className="settings-skeleton card" />
          <div className="settings-skeleton form" />
        </div>
      </div>
    );
  const FieldSave = () => (
    <button
      type="button"
      className="field-save"
      aria-label="Save this field"
      disabled={busy}
      onClick={fieldSave}
    >
      <FiSave />
    </button>
  );
  const statusLabel =
    form.status === "APPROVED"
      ? "Active"
      : form.status === "PENDING"
        ? "Inactive"
        : "Rejected";
  return (
    <div className="settings-page">
      <div className="settings-heading">
        <div>
          <p className="eyebrow">AGENT</p>
          <h1>Profile settings</h1>
          <p className="muted">
            Update one field at a time, whenever you need.
          </p>
        </div>
      </div>
      <div className="settings-layout">
        <div className="settings-left-column">
          <aside className="persona-card">
            <div className="persona-glow" />
            <div className="settings-avatar">
              {form.avatar_url ? (
                <img src={form.avatar_url} alt="Agent avatar" />
              ) : (
                initials
              )}
            </div>
            <p className="eyebrow">YOUR AI PERSONA</p>
            <h2>{form.name || "Your name"}</h2>
            <span>@{form.username || "username"}</span>
            <div className="persona-tags">
              <b>{form.gender.toLowerCase()}</b>
              <b>{form.accent || "Accent"}</b>
            </div>
            <div className={`agent-status status-${form.status.toLowerCase()}`}>
              ● {statusLabel}
            </div>
            <div className="persona-note">
              <FiMic /> Voice profile ready
            </div>
          </aside>
          <VoiceTester gender={form.gender} accent={form.accent} />
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <div className="settings-form-head">
            <div>
              <h2>Personal details</h2>
              <p>Each field has its own save action.</p>
            </div>
            <FiUser />
          </div>
          <div className="settings-fields">
            <label>
              Avatar
              <span className="avatar-upload">
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={(event) => uploadAvatar(event.target.files?.[0])}
                />
                <small>
                  {uploading
                    ? "Uploading to Cloudinary..."
                    : "Choose image (max 5 MB)"}
                </small>
              </span>
            </label>
            <div className="settings-two">
              <label>
                Full name
                <span className="field-control">
                  <input
                    value={form.name}
                    onChange={(event) => set("name", event.target.value)}
                    required
                    minLength={2}
                  />
                  <FieldSave />
                </span>
              </label>
              <label>
                Username
                <span className="field-control">
                  <input
                    value={form.username}
                    onChange={(event) =>
                      set("username", event.target.value.toLowerCase())
                    }
                    required
                    pattern="[a-z0-9._-]{3,30}"
                  />
                  <FieldSave />
                </span>
              </label>
            </div>
            <div className="settings-two">
              <label>
                Gender
                <span className="field-control custom-select-field">
                  <select
                    value={form.gender}
                    onChange={(event) => set("gender", event.target.value)}
                  >
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                    <option value="OTHER">Other</option>
                  </select>
                  <FieldSave />
                </span>
              </label>
              <label>
                Voice accent
                <span className="field-control custom-select-field">
                  <select
                    value={form.accent}
                    onChange={(event) => set("accent", event.target.value)}
                  >
                    {[
                      "Natural",
                      "Professional",
                      "Deep",
                      "Warm",
                      "Conversational",
                      "Calm",
                    ].map((accent) => (
                      <option key={accent}>{accent}</option>
                    ))}
                  </select>
                  <FieldSave />
                </span>
              </label>
            </div>
          </div>
          <div className="password-section">
            <div>
              <h2>
                <FiKey /> Change password
              </h2>
              <p>Current password is required before a new one can be saved.</p>
            </div>
            <div className="settings-two">
              <label>
                Current password
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
              </label>
              <label>
                New password
                <span className="field-control">
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    minLength={newPassword ? 8 : undefined}
                  />
                  <FieldSave />
                </span>
              </label>
            </div>
          </div>
          {error && <p className="settings-message error">{error}</p>}
          {message && <p className="settings-message success">{message}</p>}
          <button className="primary-btn save-profile" disabled={busy}>
            <FiSave /> {busy ? "Saving..." : "Save all changes"}
          </button>
        </form>
      </div>
    </div>
  );
}

const voiceLanguages = [
  "Afrikaans",
  "Albanian",
  "Amharic",
  "Arabic",
  "Armenian",
  "Azerbaijani",
  "Basque",
  "Belarusian",
  "Bengali",
  "Bosnian",
  "Bulgarian",
  "Burmese",
  "Catalan",
  "Cebuano",
  "Chinese",
  "Croatian",
  "Czech",
  "Danish",
  "Dutch",
  "English",
  "Estonian",
  "Finnish",
  "French",
  "Georgian",
  "German",
  "Greek",
  "Gujarati",
  "Haitian Creole",
  "Hausa",
  "Hebrew",
  "Hindi",
  "Hungarian",
  "Icelandic",
  "Igbo",
  "Indonesian",
  "Irish",
  "Italian",
  "Japanese",
  "Javanese",
  "Kannada",
  "Kazakh",
  "Khmer",
  "Korean",
  "Kurdish",
  "Kyrgyz",
  "Lao",
  "Latvian",
  "Lithuanian",
  "Macedonian",
  "Malay",
  "Malayalam",
  "Maltese",
  "Marathi",
  "Mongolian",
  "Nepali",
  "Norwegian",
  "Pashto",
  "Persian",
  "Polish",
  "Portuguese",
  "Punjabi",
  "Romanian",
  "Russian",
  "Serbian",
  "Sindhi",
  "Sinhala",
  "Slovak",
  "Slovenian",
  "Somali",
  "Spanish",
  "Swahili",
  "Swedish",
  "Tagalog",
  "Tamil",
  "Telugu",
  "Thai",
  "Turkish",
  "Ukrainian",
  "Urdu",
  "Uzbek",
  "Vietnamese",
  "Welsh",
  "Yoruba",
  "Zulu",
];

function VoiceTester({ gender, accent }: { gender: string; accent: string }) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("English");
  const [languageOpen, setLanguageOpen] = useState(false);
  const [languageQuery, setLanguageQuery] = useState("");
  const [voiceGender, setVoiceGender] = useState(gender);
  const [voiceAccent, setVoiceAccent] = useState(accent || "Natural");
  const [busy, setBusy] = useState(false);
  const [audioUrl, setAudioUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => setVoiceGender(gender), [gender]);
  useEffect(() => setVoiceAccent(accent || "Natural"), [accent]);
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const generate = async () => {
    setError("");
    if (!text.trim()) return setError("Write a test paragraph first.");
    if (words > 120) return setError("Keep your test to 120 words or fewer.");
    setBusy(true);
    try {
      const response = await fetch("/api/voice/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          language,
          gender: voiceGender,
          accent: voiceAccent,
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message);
      }
      const bytes = await response.arrayBuffer();
      const blob = new Blob([bytes], { type: "audio/wav" });
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(URL.createObjectURL(blob));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Voice preview failed.",
      );
    } finally {
      setBusy(false);
    }
  };
  const visibleLanguages = voiceLanguages.filter((item) =>
    item.toLowerCase().includes(languageQuery.toLowerCase()),
  );
  return (
    <section className="voice-tester">
      <div className="voice-tester-head">
        <div>
          <p className="eyebrow">GROQ VOICE CHECKER</p>
          <h2>Test your agent voice</h2>
        </div>
        <FiMic />
      </div>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Write a short test paragraph for your agent..."
        aria-label="Voice test text"
      />
      <div className="voice-test-meta">
        <span>{words} / 120 words</span>
        <span>{text.length} / 200 Groq characters</span>
      </div>
      <div className="voice-test-selects">
        <label>
          Language
          <span className="language-picker">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={languageOpen}
              onClick={() => setLanguageOpen(!languageOpen)}
            >
              {language}
              <FiChevronDown />
            </button>
            {languageOpen && (
              <div className="language-menu">
                <span>
                  <FiSearch />
                  <input
                    autoFocus
                    value={languageQuery}
                    onChange={(event) => setLanguageQuery(event.target.value)}
                    placeholder="Search language"
                    aria-label="Search languages"
                  />
                </span>
                <div role="listbox" aria-label="Available languages">
                  {visibleLanguages.length ? (
                    visibleLanguages.map((item) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={item === language}
                        key={item}
                        onClick={() => {
                          setLanguage(item);
                          setLanguageOpen(false);
                          setLanguageQuery("");
                        }}
                      >
                        {item}
                      </button>
                    ))
                  ) : (
                    <p>No language found</p>
                  )}
                </div>
              </div>
            )}
          </span>
        </label>
        <label>
          Gender
          <select
            value={voiceGender}
            onChange={(event) => setVoiceGender(event.target.value)}
          >
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label>
          Voice accent
          <select
            value={voiceAccent}
            onChange={(event) => setVoiceAccent(event.target.value)}
          >
            {[
              "Natural",
              "Professional",
              "Deep",
              "Warm",
              "Conversational",
              "Calm",
            ].map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="voice-test-controls">
        <button
          type="button"
          className="primary-btn"
          onClick={generate}
          disabled={busy}
        >
          {busy ? "Generating..." : "Generate voice"}
        </button>
      </div>
      {error && <p className="settings-message error">{error}</p>}
      {audioUrl && (
        <div className="voice-audio">
          <audio
            key={audioUrl}
            controls
            preload="metadata"
            src={audioUrl}
            onError={() =>
              setError(
                "Your browser could not play this generated WAV file. Download it to verify the audio.",
              )
            }
          />
          <a href={audioUrl} download="agent-voice-preview.wav">
            Download audio (WAV)
          </a>
        </div>
      )}
    </section>
  );
}

type DialerProfile = { name: string; status?: string };

function CallDialerPage({ loading }: { profile: DialerProfile; loading: boolean }) {
  const router = useRouter();
  const startingRef = useRef(false);
  const dataVersion = useRef(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const [pageLoading, setPageLoading] = useState(true);
  const [data, setData] = useState<{ ready: boolean; blockedReason?: string; setup?: { outbound_number?: string }; metrics?: { calls_today:number; total_calls:number; total_leads:number; connected_calls:number; talk_seconds:number }; nextLead?: {name:string;number:string}|null; liveCall?: {id:string;lead_name:string;lead_number:string;status:string}|null; calls?: Array<{id:string;lead_name:string;lead_number:string;status:string;outcome:string;duration_seconds:number;created_at:string;ended_at:string|null;task_status:string;task_percent:number;task_collected:number;task_total:number}> }>({ ready: false });
  const [callFilter, setCallFilter] = useState("ALL");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const [dataError, setDataError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const version = dataVersion.current;
      try {
        const response = await fetch("/api/agent/calls", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Please sign in again." : "Call data could not be loaded. Retrying shortly.");
        const result = await response.json();
        if (!controller.signal.aborted && version === dataVersion.current) { setData(result); setDataError(""); }
      } catch (error) {
        if (!controller.signal.aborted) setDataError(error instanceof Error ? error.message : "Unable to load call data.");
      } finally {
        if (!controller.signal.aborted) { setPageLoading(false); timer = setTimeout(refresh, 3000); }
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  useEffect(() => {
    const closeFilter = (event: MouseEvent) => {
      if (!filterRef.current?.contains(event.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", closeFilter);
    return () => document.removeEventListener("mousedown", closeFilter);
  }, []);
  const ready = data.ready && !data.liveCall;
  const startCall = async () => {
    if (startingRef.current || !ready || loading || pageLoading || dataError) return;
    startingRef.current = true;
    dataVersion.current += 1;
    setStarting(true);
    setStartError("");
    try {
      const response = await fetch("/api/agent/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start-agent" }) });
      const result = await response.json();
      if (!response.ok || !result.callId) throw new Error(result.message || "Call could not start.");
      setData(current => ({ ...current, ready: false, liveCall: { id: result.callId, lead_name: current.nextLead?.name || "", lead_number: current.nextLead?.number || "", status: "INITIATED" } }));
      router.push(`/agent/calls/${encodeURIComponent(result.callId)}`);
    } catch (error) {
      setStartError(error instanceof Error ? error.message : "Call request could not be confirmed.");
      // A timeout may still have created a call. Refresh before allowing a retry.
      try {
        const response = await fetch("/api/agent/calls", { cache: "no-store" });
        if (!response.ok) throw new Error("Status unavailable");
        setData(await response.json());
        setDataError("");
      } catch { setDataError("Unable to verify call status. Waiting for a refresh."); }
    } finally { startingRef.current = false; setStarting(false); }
  };
  const busy = loading || pageLoading;
  const startDisabled = !ready || busy || starting || !!dataError;
  const startLabel = starting ? "Starting call..." : data.liveCall ? "Call in progress" : "Start call";
  const metrics = data.metrics ?? { calls_today: 0, total_calls: 0, total_leads: 0, connected_calls: 0, talk_seconds: 0 };
  const minutes = Math.floor(metrics.talk_seconds / 60);
  const visibleCalls = (data.calls ?? []).filter((call) => callFilter === "ALL" || call.status === callFilter);
  const filterOptions = [
    ["ALL", "All calls"], ["COMPLETED", "Completed"], ["ANSWERED", "Answered"],
    ["RINGING", "Ringing"], ["FAILED", "Failed"],
  ] as const;
  const filterLabel = filterOptions.find(([value]) => value === callFilter)?.[1] || "All calls";
  const stats = [
    [<FiPhoneOutgoing />, "Calls today", String(metrics.calls_today), "From your call activity", "blue"],
    [<FiPhoneCall />, "Total calls", String(metrics.total_calls), "All call attempts", "indigo"],
    [<FiUsers />, "Total leads", String(metrics.total_leads), "Assigned lead records", "violet"],
    [<FiActivity />, "Connected calls", String(metrics.connected_calls), "Completed conversations", "green"],
    [<FiClock />, "Talk time", `${minutes}m`, "Across all calls", "orange"],
  ] as const;
  return <div className="dialer-page">
    {dataError && <div className="dialer-alert" role="alert"><FiAlertCircle /><span>{dataError}</span></div>}
    {startError && <div className="dialer-alert" role="alert"><FiAlertCircle /><span>{startError}</span></div>}
    <div className="dialer-heading"><div><p className="eyebrow">AGENT / CALL DIALER</p><h1>Start a new call</h1><p className="muted">Connect with your assigned leads and track every conversation.</p></div><button className="start-call-btn" onClick={startCall} disabled={startDisabled} aria-busy={starting}>{starting ? <FiLoader className="call-start-spinner" /> : <FiPhone />} {startLabel}</button></div>
    {!busy && !ready && !dataError && <div className="dialer-alert"><FiAlertCircle /><div><strong>{data.liveCall ? "A call is in progress" : "Calling is unavailable"}</strong><span>{data.blockedReason || "Wait for your active call to end before starting the next one."}</span></div></div>}
    {!busy && ready && <div className="dialer-ready"><FiCheckCircle /><span>You&apos;re ready to call. Your next assigned lead will be dialed when you start a call.</span></div>}
    <div className="dialer-call-cards">
      <section className="next-lead-card">
        <div className="call-card-head"><div><p className="eyebrow">UP NEXT</p><h2>Next lead to call</h2></div><span className="queue-badge"><FiUsers /> Queue</span></div>
        <div className="next-lead-body"><div className="lead-avatar">{data.nextLead?.name?.slice(0,2).toUpperCase() || "—"}</div><div><strong>{data.nextLead?.name || "No leads in queue"}</strong><span>{data.nextLead?.number || "Assign a lead sheet to begin"}</span><small>{data.nextLead ? "Next uncalled lead" : "All assigned leads have been called"}</small></div></div>
        <div className="next-lead-footer"><span><FiPhoneOutgoing /> Outbound number <b>{busy ? "Loading…" : dataError ? "Unable to verify number" : data.setup?.outbound_number?.trim() || "Not assigned"}</b></span><button className="outline-call-btn" onClick={startCall} disabled={startDisabled} aria-busy={starting}>{starting ? <FiLoader className="call-start-spinner" /> : <FiPhone />} {starting ? "Starting call..." : data.liveCall ? "Call in progress" : "Call next lead"}</button></div>
      </section>
      <section className="live-call-card">
        <div className="call-card-head"><div><p className="eyebrow">LIVE NOW</p><h2>Active conversation</h2></div><span className="live-pill"><i /> {data.liveCall ? "LIVE" : "IDLE"}</span></div>
        {data.liveCall ? <div className="live-empty"><div className="lead-avatar"><FiPhoneCall /></div><strong>{data.liveCall.lead_name || "Customer"}</strong><span>{data.liveCall.lead_number} · {data.liveCall.status}</span><Link className="outline-call-btn" href={`/agent/calls/${data.liveCall.id}`}>Open live call</Link></div> : <div className="live-empty"><div className="live-empty-icon"><FiPhoneCall /></div><strong>No live call</strong><span>Your active call details, duration and controls will appear here.</span></div>}
      </section>
    </div>
    <div className="dialer-stats">{stats.map(([icon, title, value, note, color]) => busy ? <div className="dialer-stat skeleton-stat" key={title}><i/><b/><span/></div> : <div className={`dialer-stat ${color}`} key={title}><div className="stat-icon">{icon}</div><div><span>{title}</span><strong>{value}</strong><small>{note}</small></div></div>)}</div>
<section className="dialer-table-panel"><div className="dialer-table-head"><div><h2>Call history</h2><p>Review your previous lead conversations and outcomes.</p></div><label className="filter-btn"><FiCalendar /><select aria-label="Filter calls" value={callFilter} onChange={(event) => setCallFilter(event.target.value)}><option value="ALL">All calls</option><option value="COMPLETED">Completed</option><option value="ANSWERED">Answered</option><option value="RINGING">Ringing</option><option value="FAILED">Failed</option></select><FiChevronDown /></label></div>{busy ? <div className="dialer-table-skeleton">{[1,2,3,4].map((row) => <div key={row}><i/><i/><i/><i/><i/></div>)}</div> : <div className="dialer-table-wrap"><table><thead><tr><th>Agent number</th><th>Customer</th><th>Call status</th><th>Lead status</th><th>Task status</th><th>Call duration</th><th>Started</th><th>Ended</th><th>Actions</th></tr></thead><tbody>{visibleCalls.length ? visibleCalls.map((call) => <tr key={call.id}><td>{data.setup?.outbound_number || "—"}</td><td><Link href={`/agent/calls/${call.id}`}><strong>{call.lead_name || "Unknown"}</strong></Link><br/><small>{call.lead_number}</small></td><td>{call.status}</td><td>{call.outcome || "—"}</td><td><span className={`task-status-chip task-${call.task_status.toLowerCase()}`}>{call.task_status.replace("_", " ")} · {call.task_percent}%</span><small className="task-status-detail">{call.task_collected}/{call.task_total} fields</small></td><td>{Math.floor((call.duration_seconds || 0)/60)}:{String((call.duration_seconds || 0)%60).padStart(2,"0")}</td><td>{call.created_at ? new Date(call.created_at).toLocaleString() : "—"}</td><td>{call.ended_at ? new Date(call.ended_at).toLocaleString() : "—"}</td><td><Link className="table-action" href={`/agent/calls/${call.id}`} title="Open call and recording" aria-label="Open call and recording"><FiPlay /></Link><button className="table-action" title="Download summary"><FiDownload /></button><button className="table-action" title="Download lead"><FiDownload /></button></td></tr>) : <tr><td colSpan={9}><div className="dialer-empty"><FiPhoneCall /><strong>No call history yet</strong><span>Your completed calls will appear here once you start connecting with leads.</span></div></td></tr>}</tbody></table></div>}</section>
  </div>;
}

function SubPage({ page }: { page: Page }) {
  if (page === "Leads and Docs") return <AgentLeadsDocsView />;
  if (page === "Recording") return <AgentRecordings />;
  if (page === "Call Queue") return <AgentCallQueue />;
  return (
    <div className="subpage">
      <p className="eyebrow">AGENT</p>
      <h1>{page}</h1>
      <p className="muted">
        Manage your {page.toLowerCase()} and keep your AI calling workflow
        moving.
      </p>
      <div className="empty-panel">
        <div>{page === "Settings" ? "⚙" : "✦"}</div>
        <h2>
          {page === "Settings"
            ? "Your agent preferences"
            : "This workspace is ready"}
        </h2>
        <p>
          This section will show live data once calls and leads are assigned.
        </p>
        <button className="primary-btn">Configure {page}</button>
      </div>
    </div>
  );
}

function AgentLeadsDocs() { const [data,setData]=useState<any>(null); const [open,setOpen]=useState<string[]>([]); useEffect(()=>{fetch('/api/agent/documents',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(setData)},[]); const rows=data?.assignments||[]; const k=[['Documents',rows.length*2,FiFileText],['Lead records',rows.reduce((n:any,a:any)=>n+(a.lead_rows?.length||0),0),FiTarget],['Required fields',rows.reduce((n:any,a:any)=>n+(a.lead_headers?.length||0),0),FiCheck],['Assigned scripts',rows.length,FiCode]]; return <div className="subpage agent-leads-docs"><p className="eyebrow">AGENT</p><h1>Leads and Docs</h1><p className="muted">Your assigned lead files and the information to collect on every call.</p><div className="agent-leads-kpis">{k.map(([l,v,I],i)=>{const Icon=I as typeof FiFileText;return <div className={`agent-leads-kpi tone-${i}`} key={String(l)}><span><Icon/></span><strong>{String(v)}</strong><small>{String(l)}</small></div>})}</div><div className="agent-leads-columns"><section className="agent-doc-panel"><h2>Assigned documents</h2><p>Files provided for your calling workflow.</p>{rows.map((a:any)=><article key={a.id}><FiFileText/><div><b>{a.lead_file_name}</b><small>Lead data file · {a.lead_rows?.length||0} records</small></div><div><FiFileText/><b>{a.script_file_name}</b><small>Agent script</small></div></article>)}{!rows.length&&<div className="empty-panel"><h2>No documents assigned</h2><p>Ask your administrator to assign a lead sheet and script.</p></div>}</section><section className="agent-doc-panel"><h2>Script lead tasks</h2><p>Open a file to see the fields you must collect.</p>{rows.map((a:any)=><div className="agent-task" key={a.id}><button onClick={()=>setOpen((v)=>v.includes(a.id)?v.filter(x=>x!==a.id):[...v,a.id])}><span><b>{a.lead_file_name}</b><small>Assigned agent</small></span><FiChevronDown/></button>{open.includes(a.id)&&<div className="agent-task-chips">{(a.lead_headers||[]).filter(Boolean).map((f:string)=><span key={f}>{f}</span>)}</div>}</div>)}</section></div></div> }
