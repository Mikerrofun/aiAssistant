import type { Metadata, Viewport } from "next";
import { Inter, Manrope } from "next/font/google";
import { AppShell } from "@/widgets/app-shell/ui/app-shell";
import "./globals.css";

const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-inter",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin", "cyrillic"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AI-ассистент · задачи, проекты и контент",
  description:
    "Telegram Mini App для управления задачами и проектами, голосового ввода, ежедневных сводок и генерации публикаций.",
  applicationName: "AI-ассистент",
  appleWebApp: {
    capable: true,
    title: "AI-ассистент",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#edf0f7",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className="bg-background">
      <body className={`${inter.variable} ${manrope.variable} font-sans antialiased`}>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
