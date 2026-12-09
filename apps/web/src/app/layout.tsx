import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { DailyLearningProvider } from "@/components/daily-learning-provider";
import { AppShell } from "@/components/app-shell";
import { SyncProvider } from "@/components/sync-provider";
import { appearanceBootScript } from "@/lib/appearance-shared";
import { WorkbenchProvider } from "@/lib/workbench-store";

import "@ophth-workbench/ui/styles.css";
import "../styles/spectrum.css";
import "../styles/palettes.css";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "Ophth Workbench",
  title: {
    default: "Ophth Workbench",
    template: "%s · Ophth Workbench",
  },
  description: "个人眼科学习、科研与工作记录台",
  robots: {
    index: false,
    follow: false,
    noarchive: true,
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: "#f2f4f7",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // 首屏脚本在 React 接管前把本机保存的配色写到 <html>（data-palette、mod-glass），所以这里允许属性不一致。
    <html lang="zh-CN" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootScript }} />
      </head>
      <body>
        <WorkbenchProvider>
          <SyncProvider><DailyLearningProvider><AppShell>{children}</AppShell></DailyLearningProvider></SyncProvider>
        </WorkbenchProvider>
      </body>
    </html>
  );
}
