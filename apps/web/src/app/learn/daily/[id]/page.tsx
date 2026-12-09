import { isDailyLearningId } from "@ophth-workbench/shared";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DailyLearningDetail } from "@/components/daily-learning-detail";

export const metadata: Metadata = { title: "每日疾病学习" };

export default async function DailyLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isDailyLearningId(id, "lesson")) notFound();
  return <DailyLearningDetail key={id} kind="lesson" contentId={id} />;
}
