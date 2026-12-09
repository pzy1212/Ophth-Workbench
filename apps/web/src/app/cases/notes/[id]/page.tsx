import type { Metadata } from "next";

import { CaseReader } from "@/components/case-reader";

export const metadata: Metadata = { title: "个人病例材料" };

export default async function PersonalCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CaseReader key={id} contentId={id} personal />;
}
