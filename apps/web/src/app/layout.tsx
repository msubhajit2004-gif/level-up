import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { LEVEL_BOOT_SCRIPT } from "@/components/LevelMode";
import { Providers } from "@/components/Providers";
import "./globals.css";

// One modern sans-serif for the whole app. next/font self-hosts it, so there is no external request at runtime.
const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "LEVEL UP", template: "%s | LEVEL UP" },
  description: "Your personal self-improvement companion.",
};

export const viewport: Viewport = { themeColor: "#05050a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable} data-level="up" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: LEVEL_BOOT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <a href="#main" className="skip-link">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
