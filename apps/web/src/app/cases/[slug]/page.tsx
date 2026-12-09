import {
  lateralityLabels,
  ophthalmologySpecialtyLabels,
  sourceKindLabels,
  type CaseReport,
} from "@ophth-workbench/shared";
import { Badge, EmptyState, SectionHeader } from "@ophth-workbench/ui";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileImage,
  Info,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ReadingControls } from "@/components/reading-controls";

import { caseReports, diseaseLessons, sources } from "@/lib/builtin-knowledge";

import styles from "../cases.module.css";
import detailStyles from "./case-detail.module.css";

type CaseDetailPageProps = {
  params: Promise<{ slug: string }>;
};

const dispositionLabels = {
  favored: "支持",
  "less-likely": "较不支持",
  excluded: "已排除",
} as const;

const dispositionTones = {
  favored: "accent",
  "less-likely": "warning",
  excluded: "neutral",
} as const;

const sexLabels = {
  female: "女",
  male: "男",
  "not-reported": "原文未报告",
} as const;

function displayValue(value: string | null) {
  return value ?? "原文未报告";
}

function EvidenceLinks({
  caseReport,
  evidenceRefIds,
}: {
  caseReport: CaseReport;
  evidenceRefIds: readonly string[];
}) {
  if (evidenceRefIds.length === 0) {
    return <span className={detailStyles.unreported}>未关联证据</span>;
  }

  return (
    <span className={detailStyles.evidenceLinks} aria-label="证据引用">
      {evidenceRefIds.map((evidenceId) => {
        const evidenceIndex = caseReport.evidenceReferences.findIndex(
          (evidence) => evidence.id === evidenceId,
        );
        const label = evidenceIndex >= 0 ? evidenceIndex + 1 : "?";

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
  return caseReports.map((caseReport) => ({ slug: caseReport.slug }));
}

export async function generateMetadata({
  params,
}: CaseDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const caseReport = caseReports.find((item) => item.slug === slug);

  if (!caseReport) {
    return { title: "病例未找到" };
  }

  return {
    title: caseReport.chineseTitle,
    description: caseReport.selectionReason,
  };
}

export default async function CaseDetailPage({ params }: CaseDetailPageProps) {
  const { slug } = await params;
  const caseReport = caseReports.find((item) => item.slug === slug);

  if (!caseReport) {
    notFound();
  }

  const relatedLesson = diseaseLessons.find(
    (lesson) => lesson.id === caseReport.relatedDiseaseId,
  );
  const caseSources = sources.filter((source) =>
    caseReport.sourceIds.some((sourceId) => sourceId === source.id),
  );

  return (
    <article className={detailStyles.page}>
      <nav className={detailStyles.breadcrumb} aria-label="面包屑">
        <Link href="/cases">
          <ArrowLeft size={14} aria-hidden="true" />
          病例精读
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{ophthalmologySpecialtyLabels[caseReport.specialty]}</span>
      </nav>

      <header className={detailStyles.hero}>
        <div className={detailStyles.heroCopy}>
          <div className={styles.badgeRow}>
            <Badge tone="accent">
              {ophthalmologySpecialtyLabels[caseReport.specialty]}
            </Badge>
            <Badge tone="neutral">合成病例</Badge>
          </div>
          <h1>{caseReport.chineseTitle}</h1>
          <p className={detailStyles.englishTitle} lang="en">
            {caseReport.originalTitle}
          </p>
          <div className={detailStyles.heroMeta}>
            <span>更新 {caseReport.review.contentUpdatedAt}</span>
            <span>{caseSources.length} 个来源</span>
            <span>{caseReport.evidenceReferences.length} 条证据定位</span>
          </div>
        </div>
        {relatedLesson ? (
          <Link className={detailStyles.relatedLink} href={`/learn/${relatedLesson.slug}`}>
            进入相关疾病学习
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ) : null}
      </header>

      <ReadingControls kind="case" contentId={caseReport.id} key={caseReport.id} />

      <div className={detailStyles.readingLayout}>
        <aside className={detailStyles.sideRail} aria-label="本页目录">
          <div className={detailStyles.sideRailInner}>
            <span className={detailStyles.sideLabel}>本页目录</span>
            <nav aria-label="病例章节">
              <a href="#presentation">
                <span aria-hidden="true">01</span>
                患者概况与主诉
              </a>
              <a href="#examination">
                <span aria-hidden="true">02</span>
                眼科检查
              </a>
              <a href="#investigations">
                <span aria-hidden="true">03</span>
                辅助检查
              </a>
              <a href="#imaging">
                <span aria-hidden="true">04</span>
                多模态影像
              </a>
              <a href="#reasoning">
                <span aria-hidden="true">05</span>
                诊断推理
              </a>
              <a href="#diagnosis">
                <span aria-hidden="true">06</span>
                最终诊断与鉴别
              </a>
              <a href="#management">
                <span aria-hidden="true">07</span>
                治疗与转归
              </a>
              <a href="#takeaways">
                <span aria-hidden="true">08</span>
                记住的 3 点
              </a>
              <a href="#limitations">
                <span aria-hidden="true">09</span>
                局限与不确定性
              </a>
              <a href="#evidence">
                <span aria-hidden="true">10</span>
                证据与来源
              </a>
            </nav>
          </div>
        </aside>
        <div className={detailStyles.readingColumn}>
          <section className={detailStyles.selectionPanel} aria-labelledby="why-selected">
            <h2 id="why-selected">为什么选这篇</h2>
            <p>{caseReport.selectionReason}</p>
          </section>

          <section id="presentation" className={detailStyles.readingSection}>
            <SectionHeader title="患者概况与主诉" />
            <dl className={detailStyles.patientGrid}>
              <div>
                <dt>患者代号</dt>
                <dd>{caseReport.patient.alias}</dd>
              </div>
              <div>
                <dt>年龄段</dt>
                <dd>{caseReport.patient.ageBand}</dd>
              </div>
              <div>
                <dt>性别</dt>
                <dd>{sexLabels[caseReport.patient.sex]}</dd>
              </div>
            </dl>
            <div className={detailStyles.narrativeGrid}>
              <div>
                <h3>主诉</h3>
                <p>{caseReport.chiefComplaint}</p>
              </div>
              <div>
                <h3>现病史</h3>
                <p>{caseReport.presentIllness}</p>
              </div>
              <div>
                <h3>既往史</h3>
                <p className={!caseReport.history ? detailStyles.unreported : undefined}>
                  {displayValue(caseReport.history)}
                </p>
              </div>
              <div>
                <h3>用药史</h3>
                <p
                  className={
                    !caseReport.medicationHistory ? detailStyles.unreported : undefined
                  }
                >
                  {displayValue(caseReport.medicationHistory)}
                </p>
              </div>
            </div>
          </section>

          <section id="examination" className={detailStyles.readingSection}>
            <SectionHeader title="眼科检查" />
            <div className={detailStyles.observationList}>
              {caseReport.observations.map((observation) => (
                <div className={detailStyles.observationRow} key={observation.id}>
                  <div>
                    <span>{observation.label}</span>
                    <small>{lateralityLabels[observation.laterality]}</small>
                  </div>
                  <p className={!observation.value ? detailStyles.unreported : undefined}>
                    {displayValue(observation.value)}
                  </p>
                  <EvidenceLinks
                    caseReport={caseReport}
                    evidenceRefIds={observation.evidenceRefIds}
                  />
                </div>
              ))}
            </div>
          </section>

          <section id="investigations" className={detailStyles.readingSection}>
            <SectionHeader title="辅助检查" />
            <div className={detailStyles.observationList}>
              {caseReport.investigations.map((investigation) => (
                <div className={detailStyles.observationRow} key={investigation.id}>
                  <div>
                    <span>{investigation.label}</span>
                    <small>{lateralityLabels[investigation.laterality]}</small>
                  </div>
                  <p className={!investigation.value ? detailStyles.unreported : undefined}>
                    {displayValue(investigation.value)}
                  </p>
                  <EvidenceLinks
                    caseReport={caseReport}
                    evidenceRefIds={investigation.evidenceRefIds}
                  />
                </div>
              ))}
            </div>
          </section>

          <section id="imaging" className={detailStyles.readingSection}>
            <SectionHeader title="多模态影像" />
            <div className={detailStyles.figureStack}>
              {caseReport.figures.map((figure) => {
                const figureSource = sources.find(
                  (source) => source.id === figure.sourceId,
                );

                return (
                  <figure className={detailStyles.figure} key={figure.id}>
                    <div className={detailStyles.figureHeader}>
                      <div>
                        <strong>{figure.modality}</strong>
                        <span>{lateralityLabels[figure.laterality]}</span>
                      </div>
                      <Badge tone="neutral">
                        {figure.storageMode === "metadata-only"
                          ? "仅元数据"
                          : "本地批准副本"}
                      </Badge>
                    </div>
                    {figure.assetPath ? (
                      <div className={detailStyles.assetPlaceholder}>
                        <FileImage size={24} aria-hidden="true" />
                        <span>影像暂不可预览</span>
                      </div>
                    ) : (
                      <EmptyState
                        className={detailStyles.imageEmpty}
                        density="compact"
                        headingLevel={3}
                        title="暂无可显示影像"
                        icon={<FileImage size={22} />}
                      />
                    )}
                    <figcaption className={detailStyles.figcaption}>
                      <p>{figure.chineseCaption}</p>
                      <p lang="en">
                        {figure.originalCaption ?? "Original caption: 原文未报告"}
                      </p>
                      <dl>
                        <div>
                          <dt>图号</dt>
                          <dd>{displayValue(figure.figureNumber)}</dd>
                        </div>
                        <div>
                          <dt>来源</dt>
                          <dd>{figureSource?.title ?? "原文未报告"}</dd>
                        </div>
                        <div>
                          <dt>License</dt>
                          <dd>{displayValue(figure.license)}</dd>
                        </div>
                      </dl>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </section>

          <section id="reasoning" className={detailStyles.readingSection}>
            <SectionHeader title="诊断推理时间线" />
            <ol className={detailStyles.timeline}>
              {[...caseReport.diagnosticTimeline]
                .sort((a, b) => a.order - b.order)
                .map((item) => (
                  <li key={item.id}>
                    <div className={detailStyles.timelineNumber} aria-hidden="true">
                      {String(item.order).padStart(2, "0")}
                    </div>
                    <div className={detailStyles.timelineBody}>
                      <h3>{item.title}</h3>
                      <dl>
                        <div>
                          <dt>发现</dt>
                          <dd>{item.finding}</dd>
                        </div>
                        <div>
                          <dt>解释</dt>
                          <dd>{item.interpretation}</dd>
                        </div>
                      </dl>
                      <EvidenceLinks
                        caseReport={caseReport}
                        evidenceRefIds={item.evidenceRefIds}
                      />
                    </div>
                  </li>
                ))}
            </ol>
          </section>

          <section id="diagnosis" className={detailStyles.readingSection}>
            <SectionHeader title="最终诊断与鉴别" />
            <div className={detailStyles.finalDiagnosis}>
              <span>最终诊断</span>
              <strong>{caseReport.finalDiagnosis}</strong>
            </div>
            <div className={detailStyles.tableWrap}>
              <table className={detailStyles.matrix}>
                <thead>
                  <tr>
                    <th scope="col">鉴别诊断</th>
                    <th scope="col">支持线索</th>
                    <th scope="col">反对线索</th>
                    <th scope="col">判断</th>
                  </tr>
                </thead>
                <tbody>
                  {caseReport.differentials.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.diagnosis}</th>
                      <td>
                        <ul>
                          {item.evidenceFor.map((evidence) => (
                            <li key={evidence}>{evidence}</li>
                          ))}
                        </ul>
                      </td>
                      <td>
                        <ul>
                          {item.evidenceAgainst.map((evidence) => (
                            <li key={evidence}>{evidence}</li>
                          ))}
                        </ul>
                      </td>
                      <td>
                        <Badge tone={dispositionTones[item.disposition]}>
                          {dispositionLabels[item.disposition]}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="management" className={detailStyles.readingSection}>
            <SectionHeader
              title="治疗、随访与转归"
              description={`病例学习记录 · 更新于 ${caseReport.review.contentUpdatedAt}。`}
            />
            <div className={detailStyles.managementGrid}>
              <div>
                <h3>治疗</h3>
                <p className={!caseReport.treatment ? detailStyles.unreported : undefined}>
                  {displayValue(caseReport.treatment)}
                </p>
              </div>
              <div>
                <h3>随访与转归</h3>
                <p
                  className={
                    !caseReport.followUpAndOutcome ? detailStyles.unreported : undefined
                  }
                >
                  {displayValue(caseReport.followUpAndOutcome)}
                </p>
              </div>
            </div>
          </section>

          <section id="takeaways" className={detailStyles.readingSection}>
            <SectionHeader title="本病例最值得记住的 3 点" />
            <ol className={detailStyles.takeaways}>
              {caseReport.takeaways.map((takeaway, index) => (
                <li key={takeaway}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <p>{takeaway}</p>
                </li>
              ))}
            </ol>
          </section>

          <section id="limitations" className={detailStyles.readingSection}>
            <SectionHeader title="原文局限与不确定性" />
            <ul className={detailStyles.limitations}>
              {caseReport.limitations.map((limitation) => (
                <li key={limitation}>
                  <Info size={16} aria-hidden="true" />
                  <span>{limitation}</span>
                </li>
              ))}
            </ul>
          </section>

          <section id="evidence" className={detailStyles.readingSection}>
            <SectionHeader title="证据定位与来源" />
            <ol className={detailStyles.evidenceList}>
              {caseReport.evidenceReferences.map((evidence, index) => {
                const source = sources.find(
                  (sourceItem) => sourceItem.id === evidence.sourceId,
                );

                return (
                  <li id={`evidence-${evidence.id}`} key={evidence.id}>
                    <span className={detailStyles.evidenceNumber}>[{index + 1}]</span>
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
              {caseSources.map((source) => (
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
