import type { Metadata } from "next";

import { SettingsClient } from "./settings-client";

export const metadata: Metadata = {
  title: "设置",
  description: "管理 Ophth Workbench 的本机数据与手动快照",
};

export default function SettingsPage() {
  return <SettingsClient />;
}
