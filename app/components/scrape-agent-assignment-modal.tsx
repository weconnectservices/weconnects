"use client";

import { useEffect, useMemo, useState } from "react";
import { FiCheckCircle, FiChevronDown, FiCpu, FiFileText, FiKey, FiLoader, FiUpload, FiUsers, FiX } from "react-icons/fi";

type ScrapedLead = { fullName: string; email: string; fax: string; phone: string; tel: string; address: string; country: string; sellerProfileUrl?: string };
type Agent = { id: string; name: string; username: string; status: string };
type Assignment = { agent_id: string; script_file_name: string; script_text: string };
type ScriptFile = { fileName: string; text: string; fileUrl?: string; fileType?: string };
type Credential = { id: string; provider: "GROQ" | "TELNYX"; label: string };
type CredentialAssignment = { agent_id: string; provider: "GROQ" | "TELNYX"; credential_id: string };

const scrapedHeaders = ["Full name", "Email", "Fax", "Phone", "Tel", "Address", "Country", "Seller profile"];
const responseData = async (response: Response) => {
  const text = await response.text();
  try { return text ? JSON.parse(text) : { message: `Request failed (${response.status}).` }; } catch { return { message: `Request failed (${response.status}).` }; }
};
const hasPhoneNumber = (lead: ScrapedLead) => [lead.phone, lead.tel].some(value => {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
});
const scrapedFileName = (sourceUrl: string) => {
  try {
    const host = new URL(sourceUrl).hostname.replace(/[^a-z0-9]+/gi, "-").replace(/(^-|-$)/g, "");
    return `scraped-leads-${host || "data"}-${new Date().toISOString().slice(0, 10)}.csv`;
  } catch { return `scraped-leads-${new Date().toISOString().slice(0, 10)}.csv`; }
};

export function ScrapeAgentAssignmentModal({ leads, sourceUrl, onClose, onAssigned }: { leads: ScrapedLead[]; sourceUrl: string; onClose: () => void; onAssigned: (message: string) => void }) {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [credentialAssignments, setCredentialAssignments] = useState<CredentialAssignment[]>([]);
  const [agentId, setAgentId] = useState("");
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
  const [groqCredentialId, setGroqCredentialId] = useState("");
  const [telnyxCredentialId, setTelnyxCredentialId] = useState("");
  const [scriptFile, setScriptFile] = useState<ScriptFile | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [error, setError] = useState("");
  const [credentialNotice, setCredentialNotice] = useState("");
  const callableLeads = useMemo(() => leads.filter(hasPhoneNumber), [leads]);
  const selectedAgent = agents.find(agent => agent.id === agentId);
  const currentScript = assignments.find(assignment => assignment.agent_id === agentId);
  const attachedScript = scriptFile ?? (currentScript ? { fileName: currentScript.script_file_name, text: currentScript.script_text } : null);
  const groqCredentials = credentials.filter(credential => credential.provider === "GROQ");
  const telnyxCredentials = credentials.filter(credential => credential.provider === "TELNYX");

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetch("/api/admin/agents", { cache: "no-store" }), fetch("/api/admin/scripts", { cache: "no-store" }), fetch("/api/admin/agent-credentials", { cache: "no-store" })])
      .then(async ([agentResponse, scriptResponse, credentialResponse]) => {
        const [agentData, scriptData, credentialData] = await Promise.all([responseData(agentResponse), responseData(scriptResponse), responseData(credentialResponse)]);
        if (cancelled) return;
        if (!agentResponse.ok) throw new Error(agentData.message ?? "Unable to load agents.");
        if (!scriptResponse.ok) throw new Error(scriptData.message ?? "Unable to load scripts.");
        if (!credentialResponse.ok) throw new Error(credentialData.message ?? "Unable to load credentials.");
        setAgents(agentData.agents ?? []);
        setAssignments(scriptData.assignments ?? []);
        setCredentials(credentialData.credentials ?? []);
        setCredentialAssignments(credentialData.assignments ?? []);
      })
      .catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Unable to load assignment options."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const selectAgent = (id: string) => {
    const assignmentFor = (provider: CredentialAssignment["provider"]) => credentialAssignments.find(assignment => assignment.agent_id === id && assignment.provider === provider)?.credential_id ?? "";
    setAgentId(id);
    setGroqCredentialId(assignmentFor("GROQ"));
    setTelnyxCredentialId(assignmentFor("TELNYX"));
    setAgentPickerOpen(false);
    setScriptFile(null);
    setCredentialNotice("");
    setError("");
  };

  const saveCredentials = async (showNotice: boolean) => {
    if (!agentId) { setError("Select an agent before saving credentials."); return false; }
    setSavingCredentials(true); setCredentialNotice(""); setError("");
    try {
      const response = await fetch("/api/admin/agent-credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, groqCredentialId: groqCredentialId || null, telnyxCredentialId: telnyxCredentialId || null }),
      });
      const data = await responseData(response);
      if (!response.ok) throw new Error(data.message ?? "Unable to save credentials.");
      const otherAssignments = credentialAssignments.filter(assignment => assignment.agent_id !== agentId);
      setCredentialAssignments([...otherAssignments, ...(data.assignments ?? []).map((assignment: CredentialAssignment) => ({ ...assignment, agent_id: agentId }))]);
      if (showNotice) setCredentialNotice("AI credentials saved for this agent.");
      return true;
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save credentials."); return false; }
    finally { setSavingCredentials(false); }
  };

  const uploadScript = async (file?: File) => {
    if (!file) return;
    setUploading(true); setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/admin/scripts", { method: "POST", body: form });
      const data = await responseData(response);
      if (!response.ok) throw new Error(data.message ?? "Script file could not be read.");
      if (!data.text?.trim()) throw new Error("The selected script file did not contain any text.");
      setScriptFile({ fileName: data.fileName, text: data.text, fileUrl: data.fileUrl, fileType: data.fileType });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Script file could not be uploaded."); }
    finally { setUploading(false); }
  };

  const assign = async () => {
    if (!agentId) return setError("Select an agent first.");
    if (!callableLeads.length) return setError("This extraction has no phone-ready contacts to assign.");
    if (!attachedScript?.text.trim()) return setError("Attach an agent script, or choose an agent that already has one.");
    setSaving(true); setError("");
    try {
      if (!await saveCredentials(false)) return;
      const response = await fetch("/api/admin/scripts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId,
          leadFileName: scrapedFileName(sourceUrl),
          leadFileType: "CSV",
          scriptFileName: attachedScript.fileName || "agent-script.txt",
          scriptFileUrl: scriptFile?.fileUrl,
          scriptFileType: scriptFile?.fileType,
          headers: scrapedHeaders,
          rows: callableLeads.map(lead => [lead.fullName, lead.email, lead.fax, lead.phone || lead.tel, lead.tel, lead.address, lead.country, lead.sellerProfileUrl ?? ""]),
          scriptText: attachedScript.text,
        }),
      });
      const data = await responseData(response);
      if (!response.ok) throw new Error(data.message ?? "Unable to assign the scraped leads.");
      onAssigned(data.message ?? "Scraped leads and script assigned.");
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to assign the scraped leads."); }
    finally { setSaving(false); }
  };

  return <div className="scrape-assign-backdrop" role="presentation" onMouseDown={onClose}>
    <section className="scrape-assign-modal" role="dialog" aria-modal="true" aria-labelledby="scrape-assign-title" onMouseDown={event => event.stopPropagation()}>
      <header>
        <div><p>SCRAPING / ASSIGNMENT</p><h2 id="scrape-assign-title">Assign scraped leads</h2><span>{callableLeads.length.toLocaleString()} phone-ready contacts will be attached as a lead sheet.</span></div>
        <button type="button" onClick={onClose}><FiX /></button>
      </header>
      {loading ? <div className="scrape-assign-loading"><FiLoader /> Loading available agents…</div> : <>
        <section className="scrape-agent-picker"><b>Assign to agent</b><button className="scrape-agent-picker-trigger" type="button" aria-expanded={agentPickerOpen} onClick={() => setAgentPickerOpen(open => !open)}><span><FiUsers /></span><div><strong>{selectedAgent ? selectedAgent.name : "Select an agent"}</strong><small>{selectedAgent ? `@${selectedAgent.username} · ${selectedAgent.status}` : "Only regular agents are available"}</small></div><FiChevronDown /></button>{agentPickerOpen && <div className="scrape-agent-picker-menu" role="listbox">{agents.length ? agents.map(agent => <button className={agent.id === agentId ? "selected" : ""} type="button" role="option" aria-selected={agent.id === agentId} key={agent.id} onClick={() => selectAgent(agent.id)}><span>{agent.name.split(" ").map(part => part[0]).join("").slice(0, 2)}</span><div><strong>{agent.name}</strong><small>@{agent.username} · {agent.status}</small></div>{agent.id === agentId && <FiCheckCircle />}</button>) : <p>No regular agents are available.</p>}</div>}</section>
        <small className="scrape-assign-scope"><FiUsers /> Only regular Agent accounts appear here. BPO accounts cannot receive scraped lead sheets.</small>
        <section className="scrape-assign-credentials"><div><span><FiCpu /></span><p><b>AI credentials</b><small>Optional Groq and Telnyx credentials for the selected agent. Secret keys stay encrypted on the server.</small></p></div><div className="scrape-credential-selects"><label>Groq<select value={groqCredentialId} onChange={event => { setGroqCredentialId(event.target.value); setCredentialNotice(""); }} disabled={!agentId || saving || savingCredentials}><option value="">Not assigned</option>{groqCredentials.map(credential => <option value={credential.id} key={credential.id}>{credential.label}</option>)}</select></label><label>Telnyx<select value={telnyxCredentialId} onChange={event => { setTelnyxCredentialId(event.target.value); setCredentialNotice(""); }} disabled={!agentId || saving || savingCredentials}><option value="">Not assigned</option>{telnyxCredentials.map(credential => <option value={credential.id} key={credential.id}>{credential.label}</option>)}</select></label></div><button type="button" className="scrape-save-credentials" onClick={() => void saveCredentials(true)} disabled={!agentId || saving || savingCredentials}>{savingCredentials ? "Saving credentials…" : <><FiKey /> Save credentials only</>}</button>{credentialNotice && <p className="scrape-credential-success"><FiCheckCircle /> {credentialNotice}</p>}</section>
        <section className="scrape-assign-file"><div><span><FiFileText /></span><p><b>Scraped lead sheet</b><small>{scrapedFileName(sourceUrl)} · {callableLeads.length.toLocaleString()} contacts</small></p><em><FiCheckCircle /> Attached</em></div></section>
        <section className="scrape-assign-script"><div><b>Agent script</b><small>{currentScript && !scriptFile ? `Using this agent’s current script: ${currentScript.script_file_name}` : scriptFile ? `New script attached: ${scriptFile.fileName}` : "Attach a script file, or select an agent with an existing script."}</small></div>
          <label className="scrape-assign-upload"><FiUpload /><span>{uploading ? "Reading script…" : "Attach / replace script"}</span><input type="file" accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md" disabled={uploading || saving} onChange={event => { void uploadScript(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></label>
        </section>
        {error && <p className="scrape-assign-error">{error}</p>}
        <footer><button type="button" className="admin-outline" onClick={onClose} disabled={saving || savingCredentials}>Cancel</button><button type="button" className="admin-primary" onClick={() => void assign()} disabled={loading || uploading || saving || savingCredentials || !agentId || !callableLeads.length || !attachedScript?.text.trim()}>{saving ? "Assigning…" : "Assign leads, script & credentials"}</button></footer>
      </>}
    </section>
  </div>;
}
