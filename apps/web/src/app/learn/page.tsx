import type { Metadata } from "next";

import LearnClient from "./learn-client";

export const metadata: Metadata = {
  title: "疾病学习",
  description: "按急症优先级与知识依赖组织的眼科疾病学习",
};

export default function LearnPage() {
  return <LearnClient />;
}
