"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import type { GlobeMethods } from "react-globe.gl";
import { FiActivity, FiCpu, FiShield, FiTerminal, FiZap } from "react-icons/fi";

const Globe = dynamic(() => import("react-globe.gl"), { ssr: false });

export type LiveLocation = { displayLocation: string; latitude: number; longitude: number; accuracy?: "website" | "address" | "area" };
type LiveStats = { listingsFound: number; detailPagesVisited: number; contacts: number; phones: number; emails: number; failedPages: number };

export function ScrapeLiveIntelligence({ active, progress, stats, events, locations }: { active: boolean; progress: number; stats: LiveStats; events: string[]; locations: LiveLocation[] }) {
  const points = locations.map((location, index) => ({ ...location, id: `${location.latitude}-${location.longitude}-${index}`, size: 0.24 }));
  const safeProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const progressGoalStyle = { "--goal-progress": `${safeProgress * 3.6}deg` } as React.CSSProperties;
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const latest = locations.at(-1);
  const recentEvents = events.slice(-8);
  useEffect(() => { if (latest) globeRef.current?.pointOfView({ lat: latest.latitude, lng: latest.longitude, altitude: 1.8 }, 1_200); }, [latest?.latitude, latest?.longitude]);
  useEffect(() => { const controls = globeRef.current?.controls(); if (controls) { controls.autoRotate = active; controls.autoRotateSpeed = 0.35; } }, [active]);
  return <section className={`scrape-intelligence ${active ? "active" : "complete"}`} aria-live="polite">
    <div className="scrape-hud-grid" aria-hidden="true" />
    <header className="scrape-intelligence-copy">
      <div className="scrape-engine-label"><span /><FiTerminal /> JARVIS // FIELD INTELLIGENCE <em>{active ? "LIVE" : "IDLE"}</em></div>
      <div className="scrape-live-title"><div><h2>Extraction command centre</h2><p>{active ? "Browser telemetry is being correlated with listing contact signals." : "Extraction report ready for review."}</p></div><div className="scrape-progress-goal" style={progressGoalStyle} aria-label={`Extraction progress ${safeProgress}%`}><span><b>{safeProgress}%</b><small>PROGRESS</small></span></div></div>
      <div className="scrape-hud-status"><span><FiActivity /> STREAM <b>{active ? "CONNECTED" : "PAUSED"}</b></span><span><FiShield /> SESSION <b>ISOLATED</b></span><span><FiCpu /> ENGINE <b>JARVIS 2.0</b></span><span><FiZap /> SIGNAL <b>{locations.length ? "LOCKED" : "SCANNING"}</b></span></div>
      <div className="scrape-live-stats"><span><b>Listings</b><strong>{stats.listingsFound.toLocaleString()}</strong></span><span><b>Scanned</b><strong>{stats.detailPagesVisited.toLocaleString()}</strong></span><span><b>Contacts</b><strong>{stats.contacts.toLocaleString()}</strong></span><span><b>Phones</b><strong>{stats.phones.toLocaleString()}</strong></span><span><b>Emails</b><strong>{stats.emails.toLocaleString()}</strong></span><span><b>Skipped</b><strong>{stats.failedPages.toLocaleString()}</strong></span></div>
    </header>
    <div className="scrape-globe-wrap"><div className="scrape-radar-ring ring-a" /><div className="scrape-radar-ring ring-b" />{typeof window !== "undefined" ? <Globe ref={globeRef} width={460} height={300} backgroundColor="rgba(0,0,0,0)" globeImageUrl="//unpkg.com/three-globe/example/img/earth-blue-marble.jpg" bumpImageUrl="//unpkg.com/three-globe/example/img/earth-topology.png" atmosphereColor="#30e0bc" atmosphereAltitude={0.16} pointsData={points} pointLat="latitude" pointLng="longitude" pointAltitude={0.06} pointRadius="size" pointColor={() => "#31e5c1"} pointLabel={(point: object) => (() => { const label = document.createElement("div"); const location = point as LiveLocation; label.textContent = `${location.displayLocation} (${location.accuracy === "website" ? "Website coordinates" : location.accuracy === "address" ? "Address match" : "Approximate area"})`; return label.outerHTML; })()} ringsData={points} ringLat="latitude" ringLng="longitude" ringColor={() => ["#31e5c1", "#53b7ff", "rgba(49,229,193,0)"]} ringMaxRadius={4} ringPropagationSpeed={1.3} ringRepeatPeriod={900} /> : null}<div className="scrape-globe-scan" /><div className="scrape-scanline" />{latest ? <small>LOC // {latest.displayLocation} - {latest.accuracy === "website" ? "Website coordinates" : latest.accuracy === "address" ? "Address match" : "Approximate area"}</small> : <small>Awaiting location signal</small>}<b className="scrape-radar-label">GEO // {locations.length.toString().padStart(2, "0")} LOCKS</b></div>
    <div className="scrape-terminal"><div className="scrape-terminal-head"><span><i /><i /><i /></span><b>jarvis@extractor:~$ tail -f stream.log</b><em>{recentEvents.length.toString().padStart(2, "0")} EVENTS</em></div><div className="scrape-terminal-body">{recentEvents.length ? recentEvents.map((event, index) => <p key={`${event}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><b>{event.match(/^\[([^\]]+)\]/)?.[1] ?? "SYS"}</b>{event.replace(/^\[[^\]]+\]\s*/, "")}</p>) : <p className="scrape-terminal-empty"><span>00</span><b>SYS</b>Awaiting extraction signal...</p>}</div></div>
  </section>;
}
