import { diseaseLessons, type ReadingRecord } from "@ophth-workbench/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LessonQuiz } from "./lesson-quiz";

const state = vi.hoisted(() => ({
  hydrated: true,
  persistenceStatus: "saved",
  readingRecords: [] as ReadingRecord[],
  updateReadingRecord: vi.fn(),
}));

vi.mock("@/lib/workbench-store", () => ({ useWorkbench: () => state }));

const lesson = diseaseLessons[0];

function readingRecord(quizAnswers: Record<string, number>): ReadingRecord {
  return {
    id: "reading-lesson-synthetic",
    kind: "lesson",
    contentId: lesson.id,
    status: "completed",
    bookmarked: true,
    note: "合成学习笔记",
    quizAnswers,
    startedAt: "2026-09-12T04:00:00.000Z",
    completedAt: "2026-09-12T05:00:00.000Z",
    updatedAt: "2026-09-12T05:00:00.000Z",
  };
}

beforeEach(() => {
  state.hydrated = true;
  state.persistenceStatus = "saved";
  state.readingRecords = [];
  state.updateReadingRecord.mockReset().mockReturnValue(true);
});

afterEach(cleanup);

it("saves the daily course title with submitted quiz answers", () => {
  const contentId = "daily-lesson-2026-09-12-abcdef123456";
  const questions = lesson.quiz.map((question, index) => ({ ...question, id: `${contentId}:q${index + 1}` }));
  render(<LessonQuiz contentId={contentId} contentTitle="合成每日课程" questions={questions} />);
  questions.forEach((question) => fireEvent.click(within(screen.getByRole("group", { name: question.prompt })).getAllByRole("radio")[0]!));
  fireEvent.click(screen.getByRole("button", { name: "提交自测" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("lesson", contentId, {
    contentTitle: "合成每日课程", quizAnswers: Object.fromEntries(questions.map((question) => [question.id, 0])),
  });
});

it("withholds answers and disables the quiz until hydration", () => {
  state.hydrated = false;
  render(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  expect(screen.getByRole("button", { name: "提交自测" })).toBeDisabled();
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
  expect(screen.queryByText(lesson.quiz[0].explanation)).not.toBeInTheDocument();
});

it("identifies unanswered questions and focuses the first missing answer", () => {
  render(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  fireEvent.click(screen.getByRole("button", { name: "提交自测" }));
  expect(screen.getByRole("alert")).toHaveTextContent(`还有 ${lesson.quiz.length} 道题未作答`);
  expect(screen.getAllByText("本题还未作答")).toHaveLength(lesson.quiz.length);
  expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
});

it("saves selected answers without changing reading completion, then reveals source explanations", () => {
  const { rerender } = render(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  const answers: Record<string, number> = {};
  lesson.quiz.forEach((question, index) => {
    const answer = index === 0 ? (question.correctChoiceIndex + 1) % question.choices.length : question.correctChoiceIndex;
    answers[question.id] = answer;
    const group = screen.getByRole("group", { name: question.prompt });
    fireEvent.click(within(group).getAllByRole("radio")[answer]!);
  });
  expect(screen.queryByText(lesson.quiz[0].explanation)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "提交自测" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("lesson", lesson.id, { quizAnswers: answers });

  state.readingRecords = [readingRecord(answers)];
  rerender(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  expect(screen.getByRole("status")).toHaveTextContent(`答对 ${lesson.quiz.length - 1} / ${lesson.quiz.length} 题`);
  expect(screen.getByRole("status")).toHaveFocus();
  for (const question of lesson.quiz) expect(screen.getByText(question.explanation)).toBeVisible();
  expect(screen.getByText("需要回顾")).toBeVisible();
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "重新作答" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("lesson", lesson.id, { quizAnswers: {} });
  state.readingRecords = [readingRecord({})];
  rerender(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  expect(screen.getByRole("button", { name: "提交自测" })).toBeEnabled();
  expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  expect(screen.queryByText(lesson.quiz[0].explanation)).not.toBeInTheDocument();
  for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
});

it("restores imported selections and describes unsaved results truthfully", () => {
  const { rerender } = render(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  const answers = Object.fromEntries(lesson.quiz.map((question) => [question.id, question.correctChoiceIndex]));
  state.readingRecords = [readingRecord(answers)];
  state.persistenceStatus = "memory-only";
  rerender(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  expect(screen.getByRole("status")).toHaveTextContent("自测结果仅保留在当前页面，尚未写入浏览器。");
  expect(screen.getByRole("status")).not.toHaveTextContent("已保存");
  expect(screen.getAllByRole("radio").filter((input) => (input as HTMLInputElement).checked)).toHaveLength(lesson.quiz.length);
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
});

it("preserves unsaved choices through external results and loads them only by explicit choice", () => {
  const view = render(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  const first = screen.getAllByRole("radio")[0]!;
  first.focus();
  fireEvent.click(first);
  const latest = Object.fromEntries(lesson.quiz.map((question) => [question.id, question.correctChoiceIndex]));
  state.readingRecords = [readingRecord(latest)];
  view.rerender(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  expect(first).toBeChecked();
  expect(first).toHaveFocus();
  expect(screen.getAllByRole("radio").filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(1);
  expect(screen.getByRole("alert")).toHaveTextContent("你的作答已保留");
  expect(screen.getByRole("button", { name: "提交自测" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form"));
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "载入最新作答" }));
  expect(screen.getByRole("status")).toHaveTextContent(`答对 ${lesson.quiz.length} / ${lesson.quiz.length} 题`);
  expect(screen.getByRole("status")).toHaveFocus();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("submits local quiz choices only after an explicit choice to replace external results", () => {
  const view = render(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  const mine = Object.fromEntries(lesson.quiz.map((question) => [question.id, 0]));
  for (const question of lesson.quiz) fireEvent.click(within(screen.getByRole("group", { name: question.prompt })).getAllByRole("radio")[0]!);
  const latest = Object.fromEntries(lesson.quiz.map((question) => [question.id, 1]));
  state.readingRecords = [readingRecord(latest)];
  view.rerender(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  fireEvent.click(screen.getByRole("button", { name: "使用我的作答" }));
  expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  expect(screen.getByRole("button", { name: "提交自测" })).toBeEnabled();
  state.updateReadingRecord.mockReturnValueOnce(false);
  fireEvent.click(screen.getByRole("button", { name: "提交自测" }));
  expect(screen.getByRole("alert")).toHaveTextContent("未能保存");
  for (const question of lesson.quiz) expect(within(screen.getByRole("group", { name: question.prompt })).getAllByRole("radio")[0]).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "提交自测" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("lesson", lesson.id, { quizAnswers: mine });
  state.readingRecords = [readingRecord(mine)];
  view.rerender(<LessonQuiz contentId={lesson.id} questions={lesson.quiz} />);
  expect(screen.getByRole("status")).toHaveFocus();
});
