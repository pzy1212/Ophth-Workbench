import { isDailyLearningId } from "@ophth-workbench/shared";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CaseReader } from "@/components/case-reader";

export const metadata: Metadata = { title: "每日病例精读" };

export default async function DailyCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isDailyLearningId(id, "case")) notFound();
  return <CaseReader key={id} contentId={id} />;
}
