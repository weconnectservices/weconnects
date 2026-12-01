import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./ui-overrides.css";
import "./script-dropdown-fix.css";
import "./script-confirm-modal.css";
import "./rbac-toggle-fix.css";
import "./documents-library.css";
import "./button-fix.css";
import "./custom-report-filters.css";
import "./brand-theme.css";
import { ToastProvider } from "@/app/components/toast-provider";
import { CustomReportFilters } from "@/app/components/custom-report-filters";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOCIAL_IMAGE_PATH } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "AI Voice Agents for Outbound Calling | AI We Connect",
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "AI voice agent",
    "voice workspace",
    "call automation",
    "multilingual AI",
    "sales calls",
    "outbound calling software",
    "automated calling platform",
    "AI call center",
    "BPO calling software",
    "call transcription",
    "AI We Connect",
  ],
  applicationName: SITE_NAME,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "Business software",
  referrer: "origin-when-cross-origin",
  formatDetection: { email: false, address: false, telephone: false },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  alternates: { canonical: SITE_URL },
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    url: SITE_URL,
    locale: "en_US",
    siteName: SITE_NAME,
    title: "AI Voice Agents for Outbound Calling | AI We Connect",
    description: SITE_DESCRIPTION,
    images: [
      {
        url: SOCIAL_IMAGE_PATH,
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "AI We Connect intelligent voice workspace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "AI Voice Agents for Outbound Calling | AI We Connect",
    description: SITE_DESCRIPTION,
    images: [
      {
        url: SOCIAL_IMAGE_PATH,
        width: 1200,
        height: 630,
        alt: "AI We Connect intelligent voice workspace",
      },
    ],
  },
  icons: { icon: [{ url: "/icon.png", type: "image/png" }], shortcut: "/icon.png", apple: "/icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}<CustomReportFilters /><ToastProvider /></body>
    </html>
  );
}
