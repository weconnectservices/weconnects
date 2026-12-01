"use client";

import { Toaster, ToastBar, toast } from "react-hot-toast";
import styles from "./toast-provider.module.css";

export function ToastProvider() {
  return (
    <Toaster
      position="top-right"
      gutter={10}
      toastOptions={{
        className: styles.toast,
        duration: 2000,
        style: {
          background: "#fff",
          border: "1px solid #e6e9f2",
          color: "#202536",
          maxWidth: "360px",
          padding: "12px 14px",
          boxShadow: "0 12px 32px rgba(25, 32, 56, 0.16)",
        },
        success: { iconTheme: { primary: "#16a36a", secondary: "#fff" } },
        error: { iconTheme: { primary: "#dc3f4f", secondary: "#fff" } },
      }}
      children={(t) => <div onClick={() => toast.dismiss(t.id)} role="button" tabIndex={0} aria-label="Dismiss notification"><ToastBar toast={t} /></div>}
    />
  );
}
