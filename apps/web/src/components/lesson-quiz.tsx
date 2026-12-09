"use client";

import type { QuizQuestion } from "@ophth-workbench/shared";
import { Check, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { useWorkbench } from "@/lib/workbench-store";

import styles from "./lesson-quiz.module.css";

type LessonQuizProps = {
  contentId: string;
  contentTitle?: string;
  questions: readonly QuizQuestion[];
};

function answerVersion(answers: Readonly<Record<string, number>>) {
  return JSON.stringify(Object.entries(answers).sort(([left], [right]) => left.localeCompare(right)));
}

export function LessonQuiz({ contentId, contentTitle, questions }: LessonQuizProps) {
  const { hydrated, persistenceStatus, readingRecords, updateReadingRecord } = useWorkbench();
  const record = readingRecords.find(
    (item) => item.kind === "lesson" && item.contentId === contentId,
  );
  const savedAnswers = record?.quizAnswers ?? {};
  const pendingFocusRef = useRef<"result" | "first-question" | null>(null);

  return (
    <QuizForm
      key={contentId}
      questions={questions}
      savedAnswers={savedAnswers}
      hydrated={hydrated}
      persisted={persistenceStatus === "saved"}
      pendingFocusRef={pendingFocusRef}
      onSave={(quizAnswers) => {
        if (!hydrated) return false;
        pendingFocusRef.current = Object.keys(quizAnswers).length > 0 ? "result" : "first-question";
        const saved = updateReadingRecord("lesson", contentId, { quizAnswers, ...(contentTitle === undefined ? {} : { contentTitle }) });
        if (!saved) pendingFocusRef.current = null;
        return saved;
      }}
    />
  );
}

function QuizForm({
  questions,
  savedAnswers,
  hydrated,
  persisted,
  pendingFocusRef,
  onSave,
}: {
  questions: readonly QuizQuestion[];
  savedAnswers: Readonly<Record<string, number>>;
  hydrated: boolean;
  persisted: boolean;
  pendingFocusRef: RefObject<"result" | "first-question" | null>;
  onSave: (answers: Record<string, number>) => boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, number>>({ ...savedAnswers });
  const savedVersion = answerVersion(savedAnswers);
  const [baseline, setBaseline] = useState(savedVersion);
  const [editing, setEditing] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const formId = useId();
  if (savedVersion !== baseline && !editing) {
    setBaseline(savedVersion);
    setAnswers({ ...savedAnswers });
    setShowMissing(false);
    setError("");
  }
  const conflict = editing && savedVersion !== baseline;
  const submitted = !editing && hydrated && questions.length > 0 && questions.every(
    (question) => savedAnswers[question.id] !== undefined,
  );
  const answeredCount = questions.filter((question) => answers[question.id] !== undefined).length;
  const correctCount = questions.filter(
    (question) => savedAnswers[question.id] === question.correctChoiceIndex,
  ).length;
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if ((pending === "result" && submitted) || (pending === "first-question" && !submitted)) {
      formRef.current?.querySelector<HTMLElement>(pending === "result" ? '[role="status"]' : 'input[type="radio"]')?.focus();
      pendingFocusRef.current = null;
    }
  }, [pendingFocusRef, savedVersion, submitted]);

  function focusFirstQuestion() {
    formRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
  }

  if (questions.length === 0) {
    return <p className={styles.empty}>这个主题还没有自测题。</p>;
  }

  return (
    <form
      ref={formRef}
      className={styles.quiz}
      aria-label="疾病学习自测"
      aria-busy={!hydrated}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || submitted || conflict) return;
        const missingIndex = questions.findIndex((question) => answers[question.id] === undefined);
        if (missingIndex >= 0) {
          setShowMissing(true);
          setError(`还有 ${questions.length - answeredCount} 道题未作答，请完成后提交。`);
          formRef.current?.querySelector<HTMLInputElement>(`[data-question-index="${missingIndex}"] input`)?.focus();
          return;
        }
        if (!onSave(answers)) {
          setError("自测结果未能保存，请重试。");
          return;
        }
        setEditing(false);
        setError("");
      }}
    >
      {submitted ? (
        <div className={styles.result} role="status" tabIndex={-1}>
          <div>
            <span className={`pill lg ${correctCount === questions.length ? "ok" : "warn"}`}>
              {correctCount === questions.length ? <Check className="i" aria-hidden="true" /> : null}
              答对 {correctCount} / {questions.length} 题
            </span>
            <p>{persisted ? "自测结果已保存。" : "自测结果仅保留在当前页面，尚未写入浏览器。"}</p>
          </div>
          <button
            className="btn btn-sm btn-line"
            type="button"
            disabled={!hydrated}
            onClick={() => {
              if (!hydrated || !onSave({})) {
                setError("未能重新开始，请重试。");
              } else {
                setEditing(false);
                setError("");
              }
            }}
          >
            <RotateCcw className="i" aria-hidden="true" />重新作答
          </button>
        </div>
      ) : null}

      {conflict ? <div className={styles.conflict} role="alert">
        <p>自测记录已有更新，你的作答已保留。选择使用哪一份后再提交。</p>
        <div className={styles.conflictActions}>
          <button className="btn btn-sm btn-line" type="button" onClick={() => {
            setBaseline(savedVersion);
            setAnswers({ ...savedAnswers });
            setEditing(false);
            setShowMissing(false);
            setError("");
            pendingFocusRef.current = questions.every((question) => savedAnswers[question.id] !== undefined) ? "result" : "first-question";
            focusFirstQuestion();
          }}>载入最新作答</button>
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => {
            setBaseline(savedVersion);
            setError("");
            focusFirstQuestion();
          }}>使用我的作答</button>
        </div>
        <p>使用当前作答后提交会替换最新自测记录。</p>
      </div> : null}

      <div className={styles.bar} aria-hidden="true">
        {questions.map((question, index) => {
          const done = submitted ? savedAnswers[question.id] === question.correctChoiceIndex : answers[question.id] !== undefined;
          const wrong = submitted && savedAnswers[question.id] !== question.correctChoiceIndex;
          const firstOpen = !submitted && questions.findIndex((q) => answers[q.id] === undefined) === index;
          return <i key={question.id} className={wrong ? styles.barNo : done ? styles.barOk : firstOpen ? styles.barCur : undefined} />;
        })}
      </div>
      <div className={styles.questions}>
        {questions.map((question, questionIndex) => {
          const missing = showMissing && answers[question.id] === undefined;
          const explanationId = `${formId}-explanation-${questionIndex}`;
          const missingId = `${formId}-missing-${questionIndex}`;
          const correct = savedAnswers[question.id] === question.correctChoiceIndex;

          return (
            <fieldset
              className={styles.question}
              key={question.id}
              disabled={!hydrated || submitted}
              data-question-index={questionIndex}
              aria-describedby={submitted ? explanationId : missing ? missingId : undefined}
            >
              <legend>
                <span className={styles.number} aria-hidden="true">{String(questionIndex + 1).padStart(2, "0")}</span>
                <span>{question.prompt}</span>
              </legend>
              <div className={styles.choices}>
                {question.choices.map((choice, choiceIndex) => {
                  const choiceId = `${formId}-choice-${questionIndex}-${choiceIndex}`;
                  const isCorrectChoice = submitted && choiceIndex === question.correctChoiceIndex;
                  const isWrongSelection = submitted && !isCorrectChoice && answers[question.id] === choiceIndex;

                  return (
                    <label
                      key={choiceIndex}
                      htmlFor={choiceId}
                      className={`${styles.choice} ${isCorrectChoice ? styles.correctChoice : isWrongSelection ? styles.wrongChoice : ""}`}
                    >
                      <input
                        id={choiceId}
                        type="radio"
                        name={`${formId}-${question.id}`}
                        value={choiceIndex}
                        checked={answers[question.id] === choiceIndex}
                        onChange={() => {
                          if (!hydrated || submitted) return;
                          setAnswers((current) => ({ ...current, [question.id]: choiceIndex }));
                          setEditing(true);
                          setError("");
                        }}
                      />
                      <span className={styles.choiceLetter} aria-hidden="true">{String.fromCharCode(65 + choiceIndex)}</span>
                      <span className={styles.choiceText}>{choice}</span>
                      {isCorrectChoice ? <span className={styles.choiceResult}>正确答案</span> : null}
                      {isWrongSelection ? <span className={styles.choiceResult}>你的选择</span> : null}
                    </label>
                  );
                })}
              </div>
              {missing ? <p className={styles.missing} id={missingId}>本题还未作答</p> : null}
              {submitted ? (
                <div className={styles.explanation} id={explanationId}>
                  <span className={correct ? styles.correctLabel : styles.reviewLabel}>
                    {correct ? <Check className="i" aria-hidden="true" /> : null}
                    {correct ? "回答正确" : "需要回顾"}
                  </span>
                  <p>{question.explanation}</p>
                </div>
              ) : null}
            </fieldset>
          );
        })}
      </div>

      {!submitted ? (
        <div className={styles.submitRow}>
          <span aria-live="polite">{hydrated ? `已作答 ${answeredCount} / ${questions.length} 题` : "正在读取自测记录"}</span>
          <button className="btn btn-primary" type="submit" disabled={!hydrated || conflict}>提交自测</button>
        </div>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </form>
  );
}
