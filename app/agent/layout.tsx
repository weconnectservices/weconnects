import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRegularAgent } from "@/lib/regular-agent";

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};

export default async function AgentLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  if (!await requireRegularAgent()) redirect("/login");
  return children;
}
