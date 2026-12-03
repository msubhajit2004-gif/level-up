import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Hanken_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { LEVEL_BOOT_SCRIPT } from "@/components/LevelMode";
import { Providers } from "@/components/Providers";
import "./globals.css";

// Hanken Grotesk carries the interface; Big Shoulders Display is the scoreboard face for the level, streaks and page titles.
const sans = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Big_Shoulders({ subsets: ["latin"], variable: "--font-display", display: "swap", adjustFontFallback: false });

export const metadata: Metadata = {
  title: { default: "LEVEL UP", template: "%s | LEVEL UP" },
  description: "Your personal self-improvement companion.",
};

export const viewport: Viewport = { themeColor: "#0f1011", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`} data-level="up" suppressHydrationWarning>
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
