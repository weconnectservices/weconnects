import { AuthForm } from "@/app/components/auth-form";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Create your agent profile", description: "Create an AI We Connect voice agent profile and join the workspace.", robots: { index: false, follow: false } };
export default function RegisterPage() { return <AuthForm mode="register" portal="agent" />; }
