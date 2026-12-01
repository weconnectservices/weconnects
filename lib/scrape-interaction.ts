import { randomUUID } from "node:crypto";

type Challenge = { owner: string; resolve: (code: string) => void };
type ScrapeJob = { owner: string; cancel: () => void };
const globals = globalThis as typeof globalThis & { scrapeChallenges?: Map<string, Challenge>; scrapeJobs?: Map<string, ScrapeJob> };
const challenges = globals.scrapeChallenges ??= new Map<string, Challenge>();
const jobs = globals.scrapeJobs ??= new Map<string, ScrapeJob>();

export function registerScrapeJob(id: string, owner: string, cancel: () => void) {
  jobs.set(id, { owner, cancel });
  return () => jobs.delete(id);
}

export function cancelScrapeJob(id: string, owner: string) {
  const job = jobs.get(id);
  if (!job || job.owner !== owner) return false;
  jobs.delete(id);
  job.cancel();
  return true;
}

export function requestScrapeCode(owner: string, signal: AbortSignal, notify: (id: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const cleanup = () => { clearTimeout(timer); challenges.delete(id); signal.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(new Error("Extraction cancelled.")); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("OTP expired. Start again to request a new code.")); }, 300_000);
    challenges.set(id, { owner, resolve: code => { cleanup(); resolve(code); } });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { abort(); return; }
    notify(id);
  });
}

export function submitScrapeCode(id: string, owner: string, code: string) {
  const challenge = challenges.get(id);
  if (!challenge || challenge.owner !== owner) return false;
  challenge.resolve(code);
  return true;
}
