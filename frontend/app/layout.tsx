import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { LanguageSwitch } from "@/components/language-switch";
import { LocaleProvider } from "@/components/locale-provider";
import { Toaster } from "sonner";

export const metadata: Metadata = {
  title: "NexusSales AI | Enterprise Intelligent Sales",
  description: "Next-generation AI Sales Management platform with RAG & Multi-Agent orchestration.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Toaster position="top-center" richColors />
        <LocaleProvider>
          <div className="fixed right-3 top-3 z-50">
            <LanguageSwitch />
          </div>
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
