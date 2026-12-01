import { AuthForm } from "@/app/components/auth-form";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Sign in", description: "Sign in to your AI We Connect voice workspace.", robots: { index: false, follow: false } };
export default function LoginPage() { return <AuthForm mode="login" portal="agent" />; }
