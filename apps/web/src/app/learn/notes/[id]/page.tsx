import type { Metadata } from "next";

import { PersonalEntryDetail } from "@/components/personal-entry-detail";

export const metadata: Metadata = { title: "个人学习材料" };

export default async function PersonalLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PersonalEntryDetail key={id} kind="lesson" contentId={id} />;
}
