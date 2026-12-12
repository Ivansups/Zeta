import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { UserProvider } from "@/components/user-provider";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { darkColors, lightColors } from "../theme";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Zeta — расписание и задания",
    template: "%s · Zeta",
  },
  description: "Расписание и домашние задания студентов ФКН в одном месте.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: lightColors.background },
    { media: "(prefers-color-scheme: dark)", color: darkColors.background },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
        <ToastProvider>
          <UserProvider autoFetch={false}>{children}</UserProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
