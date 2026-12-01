import { z } from "zod";

/**
 * This client is intentionally not shared with the call-agent Groq client.  A
 * scraper can be enabled/disabled independently by adding/removing only
 * SCRAPER_GROQ_API_KEY.  It accepts a page summary, never credentials or HTML,
 * and returns a small allow-listed instruction rather than executable code.
 */
const actionSchema = z.object({
  action: z.enum(["click", "fill", "select", "navigate", "wait", "submit", "request_otp", "extract_data", "finish"]),
  target: z.string().trim().max(120).optional(),
  value_source: z.enum(["admin_email", "admin_password", "admin_otp"]).optional(),
  reason: z.string().trim().max(500),
}).strict().superRefine((value, context) => {
  if (["click", "fill", "select", "submit"].includes(value.action) && !value.target) context.addIssue({ code: "custom", message: "An interactive action requires a target." });
  if (value.action === "fill" && !value.value_source) context.addIssue({ code: "custom", message: "A fill action requires an approved value source." });
});

export type ScraperDecision = z.infer<typeof actionSchema>;
export type ScraperPageSummary = {
  url: string;
  title: string;
  phase: "authentication" | "discovery" | "extraction";
  visibleText: string;
  controls: Array<{ id: string; role: string; label: string; kind?: string }>;
  fields: Array<{ id: string; label: string; type: string; autocomplete?: string }>;
};

const systemPrompt = `You are the decision engine for an authorized browser scraper. Return exactly one JSON object.
You may choose only the supplied controls/fields by id and these actions: click, fill, select, navigate, wait, submit, request_otp, extract_data, finish.
Never request passwords, OTPs, cookies, HTML, JavaScript, CAPTCHA bypasses, paywall bypasses, or access beyond the authenticated page. For fill, value_source must be admin_email, admin_password, or admin_otp. Do not return code.`;

function jsonFromResponse(content: unknown) {
  if (typeof content !== "string") return null;
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? content;
  try { return JSON.parse(fenced.trim()); } catch { return null; }
}

/** Returns null when scraper AI is not configured or unavailable. Browser rules
 * remain the safe fallback, so an AI outage never breaks a previously working
 * authenticated scraper. */
export async function requestScraperDecision(summary: ScraperPageSummary): Promise<ScraperDecision | null> {
  const apiKey = process.env.SCRAPER_GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.SCRAPER_GROQ_MODEL || "llama-3.3-70b-versatile", temperature: 0, max_tokens: 220, messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(summary) },
      ] }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const parsed = actionSchema.safeParse(jsonFromResponse(payload.choices?.[0]?.message?.content));
    if (!parsed.success) return null;
    const allowedTargets = new Set([...summary.controls, ...summary.fields].map(item => item.id));
    if (parsed.data.target && !allowedTargets.has(parsed.data.target)) return null;
    return parsed.data;
  } catch { return null; }
}

export { actionSchema as scraperDecisionSchema };
