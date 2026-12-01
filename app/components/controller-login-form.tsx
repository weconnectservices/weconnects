"use client";

import { FormEvent, useState } from "react";
import { FiEye, FiEyeOff, FiLock, FiShield, FiUser } from "react-icons/fi";

export function ControllerLoginForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage(""); setBusy(true);
    const form = new FormData(event.currentTarget);
    try { const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: form.get("username"), password: form.get("password"), portal: "admin" }) }); const data = await response.json(); if (!response.ok) setMessage(data.message || "Unable to sign in."); else window.location.assign("/controler"); } catch { setMessage("Could not reach the server. Please try again."); } finally { setBusy(false); }
  }
  return <main className="controller-login"><div className="controller-bubbles" aria-hidden="true" /><section className="controller-login-card"><div className="controller-lock"><FiShield /></div><p>AI We Connect · CONTROL CENTER</p><h1>Admin sign in</h1><span>Sign in to manage agents, calls and your workspace.</span><form onSubmit={submit}><label><FiUser /> Username<input name="username" autoComplete="username" placeholder="Admin username" required /></label><label><FiLock /> Password<div className="controller-password"><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Your password" required /><button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? <FiEyeOff /> : <FiEye />}</button></div></label>{message && <div className="controller-error">{message}</div>}<button className="controller-submit" disabled={busy}>{busy ? "Signing in…" : "Sign in to control center"}</button></form><small>Agent? Please use the regular <a href="/login">agent login</a>.</small></section></main>;
}
