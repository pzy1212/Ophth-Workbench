import {
  imageModalityLabels,
  lessonPriorityLabels,
  ophthalmologySpecialtyLabels,
  sourceKindLabels,
  type DiseaseLesson,
} from "@ophth-workbench/shared";
import { Badge, EmptyState, SectionHeader } from "@ophth-workbench/ui";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Eye,
  FileImage,
  Info,
  Stethoscope,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LessonQuiz } from "@/components/lesson-quiz";
import { ReadingControls } from "@/components/reading-controls";

import { caseReports, diseaseLessons, sources } from "@/lib/builtin-knowledge";

import styles from "../learn.module.css";
import detailStyles from "./lesson-detail.module.css";

type LessonDetailPageProps = {
  params: Promise<{ slug: string }>;
};

const priorityTones = {
  emergency: "danger",
  foundation: "accent",
  advanced: "neutral",
} as const;

function displayValue(value: string | null) {
  return value ?? "原文未报告";
}

function EvidenceLinks({
  evidenceRefIds,
  lesson,
}: {
  evidenceRefIds: readonly string[];
  lesson: DiseaseLesson;
}) {
  if (evidenceRefIds.length === 0) {
    return <span className={detailStyles.unreported}>未关联证据</span>;
  }

  return (
    <span className={detailStyles.evidenceLinks} aria-label="证据引用">
      {evidenceRefIds.map((evidenceId) => {
        const index = lesson.evidenceReferences.findIndex(
          (evidence) => evidence.id === evidenceId,
        );
        const label = index >= 0 ? index + 1 : "?";

        return (
          <a
            href={`#evidence-${evidenceId}`}
            key={evidenceId}
            aria-label={`查看证据 ${label}`}
          >
            [{label}]
          </a>
        );
      })}
    </span>
  );
}

export function generateStaticParams() {
  return diseaseLessons.map((lesson) => ({ slug: lesson.slug }));
}

export async function generateMetadata({
  params,
}: LessonDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const lesson = diseaseLessons.find((item) => item.slug === slug);

  if (!lesson) {
    return { title: "疾病主题未找到" };
  }

  return {
    title: `${lesson.chineseName} · 疾病学习`,
    description: lesson.oneLineRecognition,
  };
}

export default async function LessonDetailPage({ params }: LessonDetailPageProps) {
  const { slug } = await params;
  const lesson = diseaseLessons.find((item) => item.slug === slug);

  if (!lesson) {
    notFound();
  }

  const relatedCase = caseReports.find((caseReport) =>
    lesson.relatedCaseIds.some((caseId) => caseId === caseReport.id),
  );
  const lessonSources = sources.filter((source) =>
    lesson.sourceIds.some((sourceId) => sourceId === source.id),
  );

  return (
    <article className={detailStyles.page}>
      <nav className={detailStyles.breadcrumb} aria-label="面包屑">
        <Link href="/learn">
          <ArrowLeft size={14} aria-hidden="true" />
          疾病学习
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">
          {ophthalmologySpecialtyLabels[lesson.specialty]}
        </span>
      </nav>

      <header className={detailStyles.hero}>
        <div className={detailStyles.heroCopy}>
          <div className={styles.badgeRow}>
            <Badge tone={priorityTones[lesson.priority]}>
              {lessonPriorityLabels[lesson.priority]}
            </Badge>
          </div>
          <p className={detailStyles.specialty}>
            {ophthalmologySpecialtyLabels[lesson.specialty]}
          </p>
          <h1>{lesson.chineseName}</h1>
          <p className={detailStyles.englishName} lang="en">
            {lesson.englishName}
          </p>
          <div className={detailStyles.heroMeta}>
            <span>更新 {lesson.review.contentUpdatedAt}</span>
            <span>{lessonSources.length} 个来源</span>
            <span>{lesson.evidenceReferences.length} 条证据定位</span>
          </div>
        </div>
        {relatedCase ? (
          <Link className={detailStyles.relatedLink} href={`/cases/${relatedCase.slug}`}>
            精读关联病例
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ) : null}
      </header>

      <ReadingControls kind="lesson" contentId={lesson.id} key={lesson.id} />

      <div className={detailStyles.readingLayout}>
        <aside className={detailStyles.sideRail} aria-label="本页目录">
          <div className={detailStyles.sideRailInner}>
            <span className={detailStyles.sideLabel}>学习路径</span>
            <nav aria-label="疾病学习章节">
              <a href="#clinical-pattern">
                <span aria-hidden="true">01</span>
                临床模式
              </a>
              <a href="#diagnostic-path">
                <span aria-hidden="true">02</span>
                诊断路径
              </a>
              <a href="#tests">
                <span aria-hidden="true">03</span>
                必做与可选检查
              </a>
              <a href="#imaging">
                <span aria-hidden="true">04</span>
                影像阅片
              </a>
              <a href="#differential">
                <span aria-hidden="true">05</span>
                鉴别矩阵
              </a>
              <a href="#treatment">
                <span aria-hidden="true">06</span>
                治疗决策树
              </a>
              <a href="#follow-up">
                <span aria-hidden="true">07</span>
                随访与误区
              </a>
              <a href="#quiz">
                <span aria-hidden="true">08</span>
                {lesson.quiz.length} 道自测题
              </a>
              <a href="#evidence">
                <span aria-hidden="true">09</span>
                证据与来源
              </a>
            </nav>
          </div>
        </aside>
        <div className={detailStyles.readingColumn}>
          <section className={detailStyles.recognition} aria-labelledby="recognition-title">
            <Eye size={20} aria-hidden="true" />
            <div>
              <span>一句话识别</span>
              <h2 id="recognition-title">{lesson.oneLineRecognition}</h2>
            </div>
          </section>

          <section id="clinical-pattern" className={detailStyles.readingSection}>
            <SectionHeader title="典型人群、症状与体征" />
            <div className={detailStyles.clinicalGrid}>
              <div>
                <h3>典型人群与危险因素</h3>
                <ul>
                  {lesson.typicalPopulationAndRiskFactors.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>主诉与症状</h3>
                <ul>
                  {lesson.symptoms.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>体征</h3>
                <ul>
                  {lesson.signs.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className={detailStyles.redFlags}>
              <div className={detailStyles.redFlagHeading}>
                <AlertTriangle size={18} aria-hidden="true" />
                <h3>需要立刻处理的红旗征象</h3>
              </div>
              <ul>
                {lesson.redFlags.map((redFlag) => (
                  <li key={redFlag}>{redFlag}</li>
                ))}
              </ul>
            </div>
          </section>

          <section id="diagnostic-path" className={detailStyles.readingSection}>
            <SectionHeader title="诊断路径" />
            <ol className={detailStyles.pathList}>
              {[...lesson.diagnosticPath]
                .sort((a, b) => a.order - b.order)
                .map((step) => (
                  <li key={step.id}>
                    <div className={detailStyles.pathMarker}>
                      <span>{String(step.order).padStart(2, "0")}</span>
                    </div>
                    <div className={detailStyles.pathBody}>
                      <div className={detailStyles.pathHeading}>
                        <h3>{step.title}</h3>
                        {step.urgent ? <Badge tone="danger">急诊步骤</Badge> : null}
                      </div>
                      <p>{step.detail}</p>
                      <EvidenceLinks lesson={lesson} evidenceRefIds={step.evidenceRefIds} />
                    </div>
                  </li>
                ))}
            </ol>
          </section>

          <section id="tests" className={detailStyles.readingSection}>
            <SectionHeader title="必做与可选检查" />
            <div className={detailStyles.tableWrap}>
              <table className={detailStyles.testsTable}>
                <thead>
                  <tr>
                    <th scope="col">检查</th>
                    <th scope="col">目的</th>
                    <th scope="col">层级</th>
                    <th scope="col">证据</th>
                  </tr>
                </thead>
                <tbody>
                  {lesson.tests.map((test) => (
                    <tr key={test.id}>
                      <th scope="row">{test.name}</th>
                      <td>{test.purpose}</td>
                      <td>
                        <Badge tone={test.required ? "accent" : "neutral"}>
                          {test.required ? "必做" : "按需"}
                        </Badge>
                      </td>
                      <td>
                        <EvidenceLinks
                          lesson={lesson}
                          evidenceRefIds={test.evidenceRefIds}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="imaging" className={detailStyles.readingSection}>
            <SectionHeader title="影像阅片" />
            <div className={detailStyles.imagingGuides}>
              {lesson.imaging.map((guide) => (
                <article key={guide.modality}>
                  <div className={detailStyles.modalityHeading}>
                    <strong>{imageModalityLabels[guide.modality]}</strong>
                    <Badge tone="neutral">阅片清单</Badge>
                  </div>
                  <ul>
                    {guide.lookFor.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <p>
                    <Info size={15} aria-hidden="true" />
                    <span>{displayValue(guide.caveat)}</span>
                  </p>
                </article>
              ))}
            </div>

            <article className={detailStyles.challenge}>
              <div className={detailStyles.challengeCopy}>
                <Badge tone="accent">盲读挑战</Badge>
                <h3>{imageModalityLabels[lesson.blindImageChallenge.modality]}</h3>
                <p>{lesson.blindImageChallenge.prompt}</p>
                <details>
                  <summary>查看参考思路</summary>
                  <p>{lesson.blindImageChallenge.answer}</p>
                </details>
              </div>
              {lesson.blindImageChallenge.assetPath ? (
                <div className={detailStyles.assetPlaceholder}>
                  <FileImage size={24} aria-hidden="true" />
                  <span>挑战影像暂不可预览</span>
                </div>
              ) : (
                <EmptyState
                  className={detailStyles.imageEmpty}
                  density="compact"
                  headingLevel={3}
                  title="暂无挑战影像"
                  icon={<FileImage size={22} />}
                />
              )}
            </article>
          </section>

          <section id="differential" className={detailStyles.readingSection}>
            <SectionHeader title="鉴别诊断矩阵" />
            <div className={detailStyles.tableWrap}>
              <table className={detailStyles.differentialTable}>
                <thead>
                  <tr>
                    <th scope="col">疾病</th>
                    <th scope="col">区分特征</th>
                    <th scope="col">决定性检查</th>
                  </tr>
                </thead>
                <tbody>
                  {lesson.differentialMatrix.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.diagnosis}</th>
                      <td>{row.distinguishingFeatures}</td>
                      <td>{row.decisiveCheck}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="treatment" className={detailStyles.readingSection}>
            <SectionHeader
              title="治疗决策树"
              description={`学习参考 · 更新于 ${lesson.review.contentUpdatedAt}`}
            />
            <ol className={detailStyles.decisionTree}>
              {lesson.treatmentDecisionTree.map((node, index) => (
                <li key={node.id}>
                  <div className={detailStyles.decisionPrompt}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <p>{node.prompt}</p>
                  </div>
                  <div className={detailStyles.decisionAction}>
                    <Stethoscope size={17} aria-hidden="true" />
                    <div>
                      <span>学习动作</span>
                      <p>{node.action}</p>
                      <EvidenceLinks
                        lesson={lesson}
                        evidenceRefIds={node.evidenceRefIds}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section id="follow-up" className={detailStyles.readingSection}>
            <SectionHeader title="随访与常见误区" />
            <div className={detailStyles.followUpGrid}>
              <div>
                <h3>随访要点</h3>
                <ol>
                  {lesson.followUp.map((item, index) => (
                    <li key={item}>
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      <p>{item}</p>
                    </li>
                  ))}
                </ol>
              </div>
              <div className={detailStyles.pitfalls}>
                <h3>常见误区</h3>
                <ul>
                  {lesson.commonPitfalls.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section id="quiz" className={detailStyles.readingSection}>
            <SectionHeader
              title={`${lesson.quiz.length} 道自测题`}
            />
            <LessonQuiz contentId={lesson.id} questions={lesson.quiz} />
          </section>

          <section id="evidence" className={detailStyles.readingSection}>
            <SectionHeader title="证据定位与来源" />
            <ol className={detailStyles.evidenceList}>
              {lesson.evidenceReferences.map((evidence, index) => {
                const source = sources.find(
                  (sourceItem) => sourceItem.id === evidence.sourceId,
                );

                return (
                  <li id={`evidence-${evidence.id}`} key={evidence.id}>
                    <span>[{index + 1}]</span>
                    <div>
                      <strong>{evidence.supports}</strong>
                      <p>{evidence.locator}</p>
                      <small>{source?.title ?? "来源记录未找到"}</small>
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className={detailStyles.sourceStack}>
              {lessonSources.map((source) => (
                <article className={detailStyles.sourceCard} key={source.id}>
                  <div className={detailStyles.sourceHeading}>
                    <div>
                      <Badge tone="neutral">{sourceKindLabels[source.kind]}</Badge>
                      <h3 lang="en">{source.title}</h3>
                      <p>{source.organizationOrJournal}</p>
                    </div>
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noreferrer">
                        打开来源
                        <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  <dl className={detailStyles.sourceMeta}>
                    <div>
                      <dt>发布日期</dt>
                      <dd>{displayValue(source.publicationDate)}</dd>
                    </div>
                    <div>
                      <dt>访问日期</dt>
                      <dd>{source.accessedAt}</dd>
                    </div>
                    <div>
                      <dt>DOI</dt>
                      <dd>{displayValue(source.doi)}</dd>
                    </div>
                    <div>
                      <dt>PMID</dt>
                      <dd>{displayValue(source.pmid)}</dd>
                    </div>
                    <div>
                      <dt>License</dt>
                      <dd>{displayValue(source.license)}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}
