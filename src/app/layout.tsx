import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { messages } from "@/i18n/config";
import { I18nProvider } from "@/i18n/client";
import { getLocale, getT } from "@/i18n/server";
import { Toaster } from "@/components/ui/sonner";
import { Flash } from "@/components/flash";
import { ServiceWorker } from "@/components/service-worker";
import { TooltipProvider } from "@/components/ui/tooltip";
import { THEME_SCRIPT } from "@/components/theme-switch";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  // roots' icon as metadata (not app/favicon.ico, which would sit on every page): org pages set their own logo.
  return {
    title: { default: "roots", template: "%s – roots" },
    description: t("meta.description"),
    icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/favicon.ico", sizes: "any" }], apple: "/app-icon/180" },
    // Home-screen App on iOS: standalone, content under a translucent status bar (safe areas are handled).
    appleWebApp: { capable: true, title: "roots", statusBarStyle: "black-translucent" },
  };
}

// cover: iOS browsers only report their own toolbars in env(safe-area-inset-*) with this, so the floating bar,
// sheets and save bars sit above the browser UI instead of behind it.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fdfdfd" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1a1a" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning // the theme script sets class="dark" before React hydrates
    >
      <head>
        {/* next/script, not a raw <script>: React warns when the client re-renders a raw script tag */}
        <Script id="theme" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
        {/* ponytail: one boundary so every page may read the session/params at request time (Cache Components).
            Add per-route static shells + finer boundaries where load speed matters (public pages first). */}
        <I18nProvider locale={locale} messages={messages[locale]}>
          <TooltipProvider>
            <Suspense>{children}</Suspense>
          </TooltipProvider>
          <Toaster position="top-center" />
          <Suspense>
            <Flash />
          </Suspense>
          <ServiceWorker />
        </I18nProvider>
      </body>
    </html>
  );
}

// The language (cookie / Accept-Language) is read at request time for <html lang>.
export const instant = false;
