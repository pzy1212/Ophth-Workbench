import type {
  CaseReport,
  DiseaseLesson,
  SourceRecord,
} from "../types";

export const sources = [
  {
    id: "source-synthetic-case-fixtures",
    kind: "synthetic-case",
    title: "Ophth Workbench synthetic teaching cases, fixture set v1",
    organizationOrJournal: "Ophth Workbench",
    publicationDate: "2026-09-01",
    accessedAt: "2026-09-02",
    url: null,
    doi: null,
    pmid: null,
    license: "CC0-1.0",
    verificationNote:
      "病例人物、时间、检查数值和转归均为专门编写的合成演示数据，不对应任何真实患者。",
  },
  {
    id: "source-nei-glaucoma",
    kind: "official-reference",
    title: "Glaucoma",
    organizationOrJournal: "National Eye Institute",
    publicationDate: null,
    accessedAt: "2026-09-02",
    url: "https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/glaucoma",
    doi: null,
    pmid: null,
    license: null,
    verificationNote:
      "用于支持闭角型青光眼突发症状与紧急就医的通用教育信息；网页发布日期未明确，故保留为 null。",
  },
  {
    id: "source-angle-closure-ppp",
    kind: "guideline",
    title: "Primary Angle Closure Preferred Practice Pattern® Guidelines",
    organizationOrJournal: "American Academy of Ophthalmology / Ophthalmology",
    publicationDate: null,
    accessedAt: "2026-09-02",
    url: "https://pubmed.ncbi.nlm.nih.gov/26581557/",
    doi: "10.1016/j.ophtha.2015.10.049",
    pmid: "26581557",
    license: null,
    verificationNote:
      "PubMed 题录确认该文为原发性房角关闭诊疗指南；精确出版日未在所用题录中报告，故为 null。",
  },
  {
    id: "source-angle-closure-as-oct",
    kind: "journal-article",
    title:
      "Diagnostic accuracy of AS-OCT vs gonioscopy for detecting angle closure: a systematic review and meta-analysis",
    organizationOrJournal: "Graefe's Archive for Clinical and Experimental Ophthalmology",
    publicationDate: "2021-07-05",
    accessedAt: "2026-09-02",
    url: "https://pubmed.ncbi.nlm.nih.gov/34223989/",
    doi: "10.1007/s00417-021-05271-4",
    pmid: "34223989",
    license: null,
    verificationNote:
      "用于支持 AS-OCT 可作为房角评估辅助工具、但尚不能替代 gonioscopy 的证据边界。",
  },
  {
    id: "source-aha-crao",
    kind: "guideline",
    title:
      "Management of Central Retinal Artery Occlusion: A Scientific Statement From the American Heart Association",
    organizationOrJournal: "American Heart Association / Stroke",
    publicationDate: "2021-03-08",
    accessedAt: "2026-09-02",
    url: "https://pubmed.ncbi.nlm.nih.gov/33677974/",
    doi: "10.1161/STR.0000000000000366",
    pmid: "33677974",
    license: null,
    verificationNote:
      "用于支持 CRAO 属急性缺血性卒中范畴、需快速分诊及血管风险评估；治疗证据仍有不确定性。",
  },
] as const satisfies readonly SourceRecord[];

export const caseReports = [
  {
    id: "case-acute-angle-closure-synthetic",
    slug: "synthetic-acute-angle-closure-attack",
    chineseTitle: "红眼伴虹视：一次急性闭角发作的分诊与机制判断",
    originalTitle: "Acute Angle-Closure Attack: Triage and Mechanism-Based Reasoning",
    specialty: "glaucoma",
    contentOrigin: "synthetic-demo",
    selectionReason:
      "典型症状与体征集中，适合训练“先识别眼科急症，再判断房角关闭机制”的顺序。",
    sourceIds: [
      "source-synthetic-case-fixtures",
      "source-nei-glaucoma",
      "source-angle-closure-ppp",
      "source-angle-closure-as-oct",
    ],
    evidenceReferences: [
      {
        id: "evidence-aac-synthetic-history",
        sourceId: "source-synthetic-case-fixtures",
        locator: "case AAC / history",
        supports: "主诉、起病时间与合成病史。",
      },
      {
        id: "evidence-aac-synthetic-exam",
        sourceId: "source-synthetic-case-fixtures",
        locator: "case AAC / examination",
        supports: "视力、眼压、裂隙灯与房角检查的合成观察值。",
      },
      {
        id: "evidence-aac-emergency",
        sourceId: "source-nei-glaucoma",
        locator: "When to get help right away",
        supports: "剧烈眼痛、红眼、视物模糊和恶心提示需立即就医。",
      },
      {
        id: "evidence-aac-guideline",
        sourceId: "source-angle-closure-ppp",
        locator: "PubMed abstract: evaluation and treatment options",
        supports: "房角关闭需要机制导向的评估与治疗。",
      },
      {
        id: "evidence-aac-as-oct",
        sourceId: "source-angle-closure-as-oct",
        locator: "Abstract: conclusion",
        supports: "AS-OCT 可辅助房角评估，但不能替代 gonioscopy。",
      },
    ],
    review: {
      status: "pending",
      reviewedAt: null,
      reviewedBy: null,
      contentUpdatedAt: "2026-09-02",
      educationalOnly: true,
      note: "高保真合成样例，需由用户结合本机构流程复核后再作为学习笔记使用。",
    },
    patient: {
      alias: "模拟病例 C-014",
      synthetic: true,
      ageBand: "60–69 岁",
      sex: "female",
    },
    chiefComplaint: "右眼胀痛、视物模糊伴虹视 4 小时。",
    presentIllness:
      "傍晚在暗环境中出现右眼持续胀痛，随后出现同侧头痛与恶心；休息后未缓解。",
    history: "既往偶有暗处眼胀；未报告眼外伤或眼内手术史。",
    medicationHistory: "近期使用可能影响瞳孔或房角的药物：原文未报告。",
    observations: [
      {
        id: "case-aac-observation-va-od",
        label: "最佳矫正视力",
        value: "0.08",
        laterality: "OD",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
      {
        id: "case-aac-observation-va-os",
        label: "最佳矫正视力",
        value: "0.8",
        laterality: "OS",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
      {
        id: "case-aac-observation-iop-od",
        label: "眼压",
        value: "48 mmHg",
        laterality: "OD",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
      {
        id: "case-aac-observation-iop-os",
        label: "眼压",
        value: "16 mmHg",
        laterality: "OS",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
      {
        id: "case-aac-observation-anterior",
        label: "裂隙灯",
        value: "结膜混合充血、角膜上皮水肿、前房浅、瞳孔中度散大且对光反应迟钝",
        laterality: "OD",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
    ],
    investigations: [
      {
        id: "case-aac-investigation-gonioscopy",
        label: "压陷房角镜",
        value: "急性期角膜较清后见大范围小梁网不可见；压陷后部分开放",
        laterality: "OD",
        evidenceRefIds: [
          "evidence-aac-synthetic-exam",
          "evidence-aac-guideline",
        ],
      },
      {
        id: "case-aac-investigation-as-oct",
        label: "AS-OCT",
        value: "双眼前房浅，右眼虹膜-小梁接触范围更广",
        laterality: "OU",
        evidenceRefIds: [
          "evidence-aac-synthetic-exam",
          "evidence-aac-as-oct",
        ],
      },
      {
        id: "case-aac-investigation-fundus",
        label: "眼底",
        value: null,
        laterality: "OD",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
    ],
    figures: [
      {
        id: "case-aac-figure-as-oct",
        modality: "AS-OCT",
        laterality: "OD",
        altText: "合成示意：右眼前房浅并可见周边虹膜与小梁区接触",
        originalCaption:
          "Synthetic AS-OCT schematic showing iridotrabecular contact in the right eye.",
        chineseCaption: "合成 AS-OCT 示意：右眼虹膜-小梁接触。",
        sourceId: "source-synthetic-case-fixtures",
        figureNumber: "Synthetic figure A",
        license: "CC0-1.0",
        storageMode: "metadata-only",
        assetPath: null,
      },
    ],
    diagnosticTimeline: [
      {
        id: "case-aac-timeline-triage",
        order: 1,
        title: "先识别急症模式",
        finding: "单眼剧烈眼痛、红眼、视物模糊并伴恶心。",
        interpretation: "不等待常规门诊随访，进入眼科急症评估。",
        evidenceRefIds: [
          "evidence-aac-synthetic-history",
          "evidence-aac-emergency",
        ],
      },
      {
        id: "case-aac-timeline-pressure",
        order: 2,
        title: "确认高眼压与前节体征",
        finding: "右眼眼压 48 mmHg，伴角膜水肿、浅前房和瞳孔反应异常。",
        interpretation: "高度支持急性房角关闭，而非单纯结膜炎。",
        evidenceRefIds: ["evidence-aac-synthetic-exam"],
      },
      {
        id: "case-aac-timeline-mechanism",
        order: 3,
        title: "评估房角与机制",
        finding: "房角镜见关闭，压陷后部分开放；AS-OCT 为辅助记录。",
        interpretation: "倾向以瞳孔阻滞为主的可逆性贴附关闭，仍需排查继发机制。",
        evidenceRefIds: [
          "evidence-aac-synthetic-exam",
          "evidence-aac-guideline",
          "evidence-aac-as-oct",
        ],
      },
    ],
    finalDiagnosis: "右眼急性原发性房角关闭发作",
    differentials: [
      {
        id: "case-aac-differential-uveitis",
        diagnosis: "急性前葡萄膜炎",
        evidenceFor: ["眼痛、畏光与睫状充血可重叠"],
        evidenceAgainst: ["本例为显著高眼压、浅前房与房角关闭"],
        disposition: "less-likely",
      },
      {
        id: "case-aac-differential-keratitis",
        diagnosis: "感染性角膜炎",
        evidenceFor: ["红眼、疼痛与视力下降可重叠"],
        evidenceAgainst: ["记录未见角膜浸润，且存在浅前房与房角关闭"],
        disposition: "less-likely",
      },
      {
        id: "case-aac-differential-secondary",
        diagnosis: "继发性房角关闭",
        evidenceFor: ["单眼急性发作需要主动排查继发机制"],
        evidenceAgainst: ["病史未报告诱发药物、炎症、晶状体脱位或新生血管线索"],
        disposition: "less-likely",
      },
    ],
    treatment:
      "按急症流程快速降低眼压并缓解角膜水肿，待可安全评估后确认关闭机制与双眼房角；后续解除瞳孔阻滞的方案由眼科医师结合本机构流程决定。",
    followUpAndOutcome:
      "记录中症状与眼压在急诊处理后改善；最终视神经状态、长期眼压与具体手术结果原文未报告。",
    takeaways: [
      "红眼合并明显眼痛、视物模糊和恶心时，先排除急性房角关闭。",
      "眼压只是线索之一，应把前节检查、gonioscopy 与机制判断放在同一条推理链上。",
      "AS-OCT 适合辅助记录和解释解剖，但不能替代 gonioscopy。",
    ],
    limitations: [
      "记录未包含可靠的长期随访与视神经结局。",
      "暂无可授权的原始医学影像，当前不能完成真实影像复核。",
      "具体用药、剂量与完整治疗时序未记录。",
    ],
    vocabulary: [
      { term: "acute angle-closure attack", meaningZh: "急性房角关闭发作" },
      { term: "gonioscopy", meaningZh: "房角镜检查" },
      { term: "AS-OCT", meaningZh: "眼前节光学相干断层扫描" },
      { term: "iridotrabecular contact", meaningZh: "虹膜-小梁接触" },
      { term: "pupillary block", meaningZh: "瞳孔阻滞" },
    ],
    relatedDiseaseId: "learn-acute-angle-closure",
  },
  {
    id: "case-crao-synthetic",
    slug: "synthetic-central-retinal-artery-occlusion",
    chineseTitle: "突发无痛性单眼视力下降：把视网膜缺血放进卒中通道",
    originalTitle:
      "Central Retinal Artery Occlusion: An Ocular Stroke Pathway",
    specialty: "retina",
    contentOrigin: "synthetic-demo",
    selectionReason:
      "适合训练突发无痛性视力下降的时间敏感分诊，并强化眼科与卒中团队协作。",
    sourceIds: ["source-synthetic-case-fixtures", "source-aha-crao"],
    evidenceReferences: [
      {
        id: "evidence-crao-synthetic-history",
        sourceId: "source-synthetic-case-fixtures",
        locator: "case CRAO / history",
        supports: "起病方式、时间线与合成病史。",
      },
      {
        id: "evidence-crao-synthetic-exam",
        sourceId: "source-synthetic-case-fixtures",
        locator: "case CRAO / examination",
        supports: "视力、瞳孔、眼底与 OCT 的合成观察。",
      },
      {
        id: "evidence-crao-emergency",
        sourceId: "source-aha-crao",
        locator: "Abstract and scientific statement results",
        supports: "CRAO 属急性缺血性卒中范畴，需要紧急识别和分诊。",
      },
      {
        id: "evidence-crao-secondary-prevention",
        sourceId: "source-aha-crao",
        locator: "Scientific statement: secondary prevention",
        supports: "需要血管危险因素评估及跨学科二级预防。",
      },
    ],
    review: {
      status: "pending",
      reviewedAt: null,
      reviewedBy: null,
      contentUpdatedAt: "2026-09-02",
      educationalOnly: true,
      note: "合成急症病例，仅用于验证学习结构；治疗时间窗和适应证应按最新院内卒中流程复核。",
    },
    patient: {
      alias: "模拟病例 C-027",
      synthetic: true,
      ageBand: "70–79 岁",
      sex: "male",
    },
    chiefComplaint: "左眼突发无痛性视力下降 70 分钟。",
    presentIllness:
      "阅读时左眼视野突然变暗，数十秒内降至仅能辨认手动；无眼痛，无闪光感。",
    history: "记录中有高血压史；是否存在短暂性视力丧失前驱原文未报告。",
    medicationHistory: null,
    observations: [
      {
        id: "case-crao-observation-va-os",
        label: "视力",
        value: "HM/30 cm",
        laterality: "OS",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
      {
        id: "case-crao-observation-va-od",
        label: "最佳矫正视力",
        value: "0.8",
        laterality: "OD",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
      {
        id: "case-crao-observation-rapd",
        label: "相对性传入性瞳孔障碍 RAPD",
        value: "阳性",
        laterality: "OS",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
      {
        id: "case-crao-observation-anterior",
        label: "眼前节",
        value: "未见可解释重度视力下降的异常",
        laterality: "OS",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
    ],
    investigations: [
      {
        id: "case-crao-investigation-fundus",
        label: "眼底照相",
        value: "后极部视网膜弥漫苍白，黄斑中心相对呈樱桃红样改变，动脉变细",
        laterality: "OS",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
      {
        id: "case-crao-investigation-oct",
        label: "Macular OCT",
        value: "内层视网膜弥漫性高反射并轻度增厚",
        laterality: "OS",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
      {
        id: "case-crao-investigation-inflammatory",
        label: "巨细胞动脉炎相关病史与炎症指标",
        value: null,
        laterality: "not-applicable",
        evidenceRefIds: ["evidence-crao-synthetic-history"],
      },
      {
        id: "case-crao-investigation-stroke",
        label: "卒中病因学评估",
        value: null,
        laterality: "not-applicable",
        evidenceRefIds: ["evidence-crao-secondary-prevention"],
      },
    ],
    figures: [
      {
        id: "case-crao-figure-fundus",
        modality: "fundus-photography",
        laterality: "OS",
        altText: "合成示意：左眼后极部视网膜苍白并见黄斑樱桃红样改变",
        originalCaption:
          "Synthetic fundus schematic showing diffuse retinal whitening with a cherry-red spot.",
        chineseCaption: "合成眼底示意：视网膜苍白与黄斑樱桃红样改变。",
        sourceId: "source-synthetic-case-fixtures",
        figureNumber: "Synthetic figure B",
        license: "CC0-1.0",
        storageMode: "metadata-only",
        assetPath: null,
      },
      {
        id: "case-crao-figure-oct",
        modality: "OCT",
        laterality: "OS",
        altText: "合成示意：黄斑 OCT 显示内层视网膜高反射",
        originalCaption:
          "Synthetic OCT schematic showing inner retinal hyperreflectivity.",
        chineseCaption: "合成 OCT 示意：内层视网膜弥漫性高反射。",
        sourceId: "source-synthetic-case-fixtures",
        figureNumber: "Synthetic figure C",
        license: "CC0-1.0",
        storageMode: "metadata-only",
        assetPath: null,
      },
    ],
    diagnosticTimeline: [
      {
        id: "case-crao-timeline-pattern",
        order: 1,
        title: "识别突发无痛性单眼视力下降",
        finding: "左眼在数十秒内发生重度、无痛性视力下降。",
        interpretation: "优先考虑视网膜或视神经急性缺血，并记录最后正常时间。",
        evidenceRefIds: [
          "evidence-crao-synthetic-history",
          "evidence-crao-emergency",
        ],
      },
      {
        id: "case-crao-timeline-localize",
        order: 2,
        title: "瞳孔与眼底定位",
        finding: "左眼 RAPD 阳性，眼底见视网膜苍白和黄斑樱桃红样改变。",
        interpretation: "定位于左眼视网膜动脉灌注障碍。",
        evidenceRefIds: ["evidence-crao-synthetic-exam"],
      },
      {
        id: "case-crao-timeline-triage",
        order: 3,
        title: "并行启动急症评估",
        finding: "起病仅 70 分钟，病因与禁忌证信息尚不完整。",
        interpretation: "进入院内急性视网膜缺血/卒中协作通道，不因等待完整门诊检查而延误。",
        evidenceRefIds: ["evidence-crao-emergency"],
      },
    ],
    finalDiagnosis: "左眼视网膜中央动脉阻塞 CRAO",
    differentials: [
      {
        id: "case-crao-differential-arteritic",
        diagnosis: "动脉炎性 CRAO / 巨细胞动脉炎",
        evidenceFor: ["年龄段使其成为必须主动排查的危险诊断"],
        evidenceAgainst: ["相关全身症状与炎症指标原文未报告，不能据此排除"],
        disposition: "less-likely",
      },
      {
        id: "case-crao-differential-optic-neuropathy",
        diagnosis: "急性缺血性视神经病变",
        evidenceFor: ["突发无痛性视力下降与 RAPD 可重叠"],
        evidenceAgainst: ["眼底与 OCT 表现更符合内层视网膜缺血"],
        disposition: "less-likely",
      },
      {
        id: "case-crao-differential-retinal-detachment",
        diagnosis: "视网膜脱离",
        evidenceFor: ["可出现突发单眼视力下降"],
        evidenceAgainst: ["记录无闪光感，眼底未见脱离而见弥漫性视网膜缺血"],
        disposition: "excluded",
      },
    ],
    treatment:
      "记录最后正常时间并启动院内急性视网膜缺血/卒中通道；眼科与卒中团队同步排除模拟诊断、评估动脉炎性病因及可能的再灌注适应证。现有再灌注证据仍存在不确定性。",
    followUpAndOutcome:
      "记录仅覆盖急诊首诊；最终血管病因、治疗选择与视力转归原文未报告。",
    takeaways: [
      "CRAO 是时间敏感的眼部卒中急症，第一步是快速分诊而不是等待所有检查结束。",
      "最后正常时间、RAPD、扩瞳眼底检查和 OCT 可以共同支持快速定位。",
      "急性处置与二级预防需要眼科、神经科/卒中团队和全科协作，且应明确证据不确定性。",
    ],
    limitations: [
      "记录仅覆盖急诊首诊，病因学与长期结局信息不完整。",
      "暂无可授权的眼底或 OCT 原图，当前不能完成真实影像复核。",
      "病因、治疗结果与随访视力原文未报告。",
    ],
    vocabulary: [
      {
        term: "central retinal artery occlusion (CRAO)",
        meaningZh: "视网膜中央动脉阻塞",
      },
      { term: "ocular stroke", meaningZh: "眼部卒中" },
      {
        term: "relative afferent pupillary defect (RAPD)",
        meaningZh: "相对性传入性瞳孔障碍",
      },
      { term: "cherry-red spot", meaningZh: "黄斑樱桃红斑" },
      { term: "inner retinal hyperreflectivity", meaningZh: "内层视网膜高反射" },
    ],
    relatedDiseaseId: "learn-crao",
  },
] as const satisfies readonly CaseReport[];

export const diseaseLessons = [
  {
    id: "learn-acute-angle-closure",
    slug: "acute-angle-closure-attack",
    chineseName: "急性房角关闭发作",
    englishName: "Acute angle-closure attack",
    specialty: "glaucoma",
    priority: "emergency",
    status: "in-progress",
    oneLineRecognition:
      "突发单眼眼痛、红眼、视物模糊/虹视并伴恶心时，要把急性房角关闭当作眼科急症立即排查。",
    typicalPopulationAndRiskFactors: [
      "解剖性浅前房或狭窄房角",
      "年龄增长与晶状体相关拥挤",
      "远视眼及较短眼轴",
      "既往暗处或散瞳后短暂眼胀/虹视",
      "具体诱因和继发机制需逐例核实，不能只凭人群特征下诊断",
    ],
    symptoms: [
      "突发眼痛或同侧头痛",
      "视物模糊、虹视",
      "红眼",
      "恶心或呕吐",
    ],
    redFlags: [
      "红眼合并明显视力下降",
      "剧烈眼痛伴恶心/呕吐",
      "中度散大且反应迟钝的瞳孔",
      "显著升高的眼压或触诊眼球变硬",
      "不能因伴头痛而只按神经系统或消化系统症状处理",
    ],
    signs: [
      "结膜混合充血或睫状充血",
      "角膜水肿",
      "前房浅",
      "瞳孔中度散大、对光反应迟钝",
      "眼压升高",
      "gonioscopy 显示房角关闭；急性期检查条件可能受角膜水肿影响",
    ],
    diagnosticPath: [
      {
        id: "learn-aac-path-recognize",
        order: 1,
        title: "识别急症并同步记录眼别与起病时间",
        detail:
          "对眼痛、红眼、视物模糊及恶心的组合保持警觉，立即安排眼科检查。",
        urgent: true,
        evidenceRefIds: ["learn-evidence-aac-nei-emergency"],
      },
      {
        id: "learn-aac-path-confirm",
        order: 2,
        title: "确认前节体征与眼压",
        detail:
          "检查视力、瞳孔、角膜、前房深度和眼压，同时寻找可提示继发性关闭的线索。",
        urgent: true,
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
      {
        id: "learn-aac-path-angle",
        order: 3,
        title: "评估双眼房角与关闭机制",
        detail:
          "条件允许时完成 gonioscopy；AS-OCT/UBM 用于补充解剖记录或机制判断。",
        urgent: true,
        evidenceRefIds: [
          "learn-evidence-aac-ppp",
          "learn-evidence-aac-as-oct",
        ],
      },
      {
        id: "learn-aac-path-damage",
        order: 4,
        title: "急性期后评估结构和功能损害",
        detail:
          "角膜恢复透明且眼压稳定后，再系统评估视神经、视野及双眼长期风险。",
        urgent: false,
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
    ],
    tests: [
      {
        id: "learn-aac-test-iop",
        name: "眼压测量",
        purpose: "识别眼压急剧升高并跟踪急诊处理反应。",
        required: true,
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
      {
        id: "learn-aac-test-slit-lamp",
        name: "裂隙灯检查",
        purpose: "评估角膜水肿、前房深度、炎症与瞳孔状态。",
        required: true,
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
      {
        id: "learn-aac-test-gonioscopy",
        name: "gonioscopy",
        purpose: "确认房角关闭范围，并通过压陷等信息帮助判断机制。",
        required: true,
        evidenceRefIds: [
          "learn-evidence-aac-ppp",
          "learn-evidence-aac-as-oct",
        ],
      },
      {
        id: "learn-aac-test-as-oct",
        name: "AS-OCT",
        purpose: "非接触记录房角与前节解剖，作为 gonioscopy 的辅助。",
        required: false,
        evidenceRefIds: ["learn-evidence-aac-as-oct"],
      },
      {
        id: "learn-aac-test-ubm",
        name: "UBM",
        purpose: "在怀疑 plateau iris、睫状体或晶状体后方机制时补充评估。",
        required: false,
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
    ],
    imaging: [
      {
        modality: "AS-OCT",
        lookFor: [
          "虹膜-小梁接触",
          "前房深度与房角开放距离",
          "晶状体隆起及虹膜形态",
          "双眼对称性",
        ],
        caveat: "AS-OCT 可辅助筛查和记录，但当前证据不支持其完全替代 gonioscopy。",
      },
      {
        modality: "UBM",
        lookFor: ["睫状体位置", "plateau iris 构型", "虹膜或晶状体后方占位/积液线索"],
        caveat: "接触式检查需结合急性期眼表状态与操作者经验。",
      },
    ],
    differentialMatrix: [
      {
        id: "learn-aac-diff-uveitis",
        diagnosis: "急性前葡萄膜炎",
        distinguishingFeatures:
          "常见前房炎症细胞/闪辉与缩瞳倾向；眼压可低、正常或升高，不能只靠眼压鉴别。",
        decisiveCheck: "裂隙灯炎症体征、前房深度与 gonioscopy。",
      },
      {
        id: "learn-aac-diff-keratitis",
        diagnosis: "角膜炎",
        distinguishingFeatures: "角膜上皮缺损或浸润更突出，需重视接触镜和感染风险史。",
        decisiveCheck: "荧光素染色与裂隙灯角膜检查。",
      },
      {
        id: "learn-aac-diff-scleritis",
        diagnosis: "巩膜炎",
        distinguishingFeatures: "深部疼痛和巩膜压痛明显，但通常不以浅前房和房角关闭为核心。",
        decisiveCheck: "巩膜检查、眼压、前房深度与房角评估。",
      },
      {
        id: "learn-aac-diff-secondary",
        diagnosis: "继发性房角关闭",
        distinguishingFeatures:
          "可由药物、炎症、新生血管、晶状体异常或睫状体前旋等不同机制引起。",
        decisiveCheck: "详细病史、双眼 gonioscopy，并按线索选择 AS-OCT/UBM。",
      },
    ],
    treatmentDecisionTree: [
      {
        id: "learn-aac-treatment-triage",
        prompt: "是否怀疑急性房角关闭？",
        action: "立即转入眼科急症流程，同时核对眼别、视力、眼压和禁忌证。",
        nextNodeId: "learn-aac-treatment-pressure",
        evidenceRefIds: [
          "learn-evidence-aac-nei-emergency",
          "learn-evidence-aac-ppp",
        ],
      },
      {
        id: "learn-aac-treatment-pressure",
        prompt: "眼压是否显著升高且角膜水肿影响检查？",
        action:
          "按本机构急诊方案快速降低眼压，并监测眼压与角膜状态变化。",
        nextNodeId: "learn-aac-treatment-mechanism",
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
      {
        id: "learn-aac-treatment-mechanism",
        prompt: "房角关闭机制是否明确？",
        action:
          "完成 gonioscopy，并在需要时以 AS-OCT/UBM 补充；区分瞳孔阻滞与非瞳孔阻滞/继发机制。",
        nextNodeId: "learn-aac-treatment-definitive",
        evidenceRefIds: [
          "learn-evidence-aac-ppp",
          "learn-evidence-aac-as-oct",
        ],
      },
      {
        id: "learn-aac-treatment-definitive",
        prompt: "急性期已稳定？",
        action:
          "由眼科医师依据机制、晶状体状态、视神经损害和双眼风险制定解除阻滞及长期方案。",
        nextNodeId: null,
        evidenceRefIds: ["learn-evidence-aac-ppp"],
      },
    ],
    followUp: [
      "复查眼压、角膜透明度、前房反应与房角状态。",
      "急性期后记录视神经结构与视野基线。",
      "评估对侧眼房角风险，而不是只随访发作眼。",
      "核对患者对复发警示症状和复诊节点的理解。",
    ],
    commonPitfalls: [
      "把恶心和头痛作为主诉而漏查眼部。",
      "只看到高眼压就结束诊断，不继续判断房角和关闭机制。",
      "把 AS-OCT 当成 gonioscopy 的完全替代。",
      "忽略对侧眼与药物/炎症等继发性病因。",
      "在角膜水肿影响观察时虚构眼底或视神经结论；应记录为未能评估。",
    ],
    quiz: [
      {
        id: "learn-aac-quiz-1",
        prompt: "哪组表现最需要立即排查急性房角关闭？",
        choices: [
          "双眼缓慢干涩半年",
          "单眼剧痛、红眼、视物模糊伴恶心",
          "无痛性飞蚊逐渐增多一年",
          "阅读后短暂视疲劳",
        ],
        correctChoiceIndex: 1,
        explanation: "该组合是急性房角关闭的典型急症提示，需立即眼科评估。",
      },
      {
        id: "learn-aac-quiz-2",
        prompt: "确认房角关闭并分析机制的核心检查是什么？",
        choices: ["角膜地形图", "眼底照相", "gonioscopy", "色觉检查"],
        correctChoiceIndex: 2,
        explanation: "gonioscopy 仍是房角评估的核心；影像可作为辅助。",
      },
      {
        id: "learn-aac-quiz-3",
        prompt: "关于 AS-OCT，哪项表述更准确？",
        choices: [
          "可以完全替代 gonioscopy",
          "只能用于视网膜疾病",
          "可辅助记录前节解剖，但不能完全替代 gonioscopy",
          "急性发作时永远禁用",
        ],
        correctChoiceIndex: 2,
        explanation: "现有系统综述支持其辅助价值，同时提示不能取代 gonioscopy。",
      },
      {
        id: "learn-aac-quiz-4",
        prompt: "急性期角膜水肿导致眼底无法看清时，应如何记录？",
        choices: [
          "按常见表现补写正常",
          "记录未能评估并在条件允许时复查",
          "省略该字段",
          "推断已有青光眼性视神经损害",
        ],
        correctChoiceIndex: 1,
        explanation: "不可推断未观察到的事实；应明确记录当前无法评估。",
      },
      {
        id: "learn-aac-quiz-5",
        prompt: "急性期稳定后，哪项最容易被遗漏？",
        choices: [
          "记录主诉",
          "只复查发作眼视力",
          "评估对侧眼房角与长期风险",
          "询问是否眼痛",
        ],
        correctChoiceIndex: 2,
        explanation: "房角关闭疾病常具有双眼解剖风险，需要系统评估对侧眼。",
      },
    ],
    blindImageChallenge: {
      modality: "AS-OCT",
      prompt:
        "在不看诊断的情况下，先描述前房深度、虹膜形态和虹膜-小梁接触，再提出需要 gonioscopy 回答的问题。",
      answer:
        "合成目标答案：前房浅、周边虹膜前移并疑有虹膜-小梁接触；仍需 gonioscopy 确认关闭范围与压陷后开放情况。",
      assetPath: null,
    },
    relatedCaseIds: ["case-acute-angle-closure-synthetic"],
    relatedProjectIds: [],
    sourceIds: [
      "source-nei-glaucoma",
      "source-angle-closure-ppp",
      "source-angle-closure-as-oct",
    ],
    evidenceReferences: [
      {
        id: "learn-evidence-aac-nei-emergency",
        sourceId: "source-nei-glaucoma",
        locator: "When to get help right away",
        supports: "急性闭角相关突发眼痛、红眼、视物模糊和恶心需立即就医。",
      },
      {
        id: "learn-evidence-aac-ppp",
        sourceId: "source-angle-closure-ppp",
        locator: "PubMed abstract: diagnosis and management scope",
        supports: "原发性房角关闭需系统评估，并依据机制选择治疗与随访。",
      },
      {
        id: "learn-evidence-aac-as-oct",
        sourceId: "source-angle-closure-as-oct",
        locator: "Abstract: results and conclusion",
        supports: "AS-OCT 有辅助检测价值，但不能替代 gonioscopy。",
      },
    ],
    review: {
      status: "pending",
      reviewedAt: null,
      reviewedBy: null,
      contentUpdatedAt: "2026-09-02",
      educationalOnly: true,
      note: "治疗节点仅表达学习顺序；具体药物、剂量和操作遵循最新指南与本机构急诊流程。",
    },
  },
  {
    id: "learn-crao",
    slug: "central-retinal-artery-occlusion",
    chineseName: "视网膜中央动脉阻塞",
    englishName: "Central retinal artery occlusion",
    specialty: "retina",
    priority: "emergency",
    status: "queued",
    oneLineRecognition:
      "突发、无痛、重度单眼视力下降伴 RAPD 和急性视网膜缺血体征时，应按眼部卒中急症快速分诊。",
    typicalPopulationAndRiskFactors: [
      "年龄增长",
      "高血压、糖尿病、血脂异常和吸烟等血管危险因素",
      "颈动脉或心源性栓塞风险",
      "特定年龄与症状组合下需排查巨细胞动脉炎等动脉炎性病因",
      "危险因素支持病因评估，但不能取代眼底定位与急症检查",
    ],
    symptoms: [
      "突发无痛性单眼视力下降",
      "视野突然变暗或缺损",
      "严重程度可从局部视野缺损到仅存光感",
      "短暂性单眼黑蒙史可能存在，也可能原文未报告",
    ],
    redFlags: [
      "数秒至数分钟发生的单眼视力下降",
      "明显 RAPD",
      "眼底提示视网膜低灌注",
      "伴新发头痛、头皮触痛、下颌间歇性跛行或全身症状时需紧急考虑动脉炎性病因",
      "不能因眼部无痛而降低分诊优先级",
    ],
    signs: [
      "患眼视力显著下降",
      "RAPD（严重单眼或不对称受累时）",
      "视网膜弥漫性苍白或混浊",
      "黄斑樱桃红样改变可见，但不是所有时间点都必须出现",
      "视网膜动脉变细、血流柱中断或可见栓子",
      "急性 OCT 可见内层视网膜高反射和增厚",
    ],
    diagnosticPath: [
      {
        id: "learn-crao-path-time",
        order: 1,
        title: "记录最后正常时间并按急症分流",
        detail:
          "突发无痛性单眼视力下降应立即记录眼别、准确起病时间/最后正常时间，并启动急诊协作。",
        urgent: true,
        evidenceRefIds: ["learn-evidence-crao-emergency"],
      },
      {
        id: "learn-crao-path-confirm",
        order: 2,
        title: "快速眼科确认并排除模拟诊断",
        detail:
          "检查视力、瞳孔和扩瞳眼底；OCT 可帮助定位内层视网膜缺血，同时排除玻璃体出血、视网膜脱离等。",
        urgent: true,
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
      {
        id: "learn-crao-path-arteritic",
        order: 3,
        title: "并行评估动脉炎性病因",
        detail:
          "结合年龄、症状与体征判断是否需立即启动巨细胞动脉炎相关评估；缺失信息应标记为未报告。",
        urgent: true,
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
      {
        id: "learn-crao-path-stroke",
        order: 4,
        title: "进入卒中病因学与二级预防评估",
        detail:
          "眼科、卒中团队与内科协作评估血管危险因素和潜在栓塞来源。",
        urgent: true,
        evidenceRefIds: ["learn-evidence-crao-prevention"],
      },
    ],
    tests: [
      {
        id: "learn-crao-test-pupil-fundus",
        name: "视力、瞳孔与扩瞳眼底检查",
        purpose: "确认传入通路异常与视网膜低灌注体征，并排除主要眼科模拟诊断。",
        required: true,
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
      {
        id: "learn-crao-test-oct",
        name: "Macular OCT",
        purpose: "识别急性内层视网膜缺血，并形成可复核的结构基线。",
        required: true,
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
      {
        id: "learn-crao-test-arteritic",
        name: "动脉炎性病因评估",
        purpose: "在适用人群中结合病史、体征与炎症指标紧急排查巨细胞动脉炎。",
        required: true,
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
      {
        id: "learn-crao-test-vascular",
        name: "急性卒中与血管病因学评估",
        purpose: "评估脑血管事件、颈动脉/心源性来源和可干预危险因素。",
        required: true,
        evidenceRefIds: [
          "learn-evidence-crao-emergency",
          "learn-evidence-crao-prevention",
        ],
      },
      {
        id: "learn-crao-test-ffa",
        name: "FFA",
        purpose: "在不会延误急症处置且确有诊断需要时补充观察视网膜灌注。",
        required: false,
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
    ],
    imaging: [
      {
        modality: "fundus-photography",
        lookFor: [
          "视网膜苍白范围",
          "黄斑樱桃红样改变",
          "动脉变细或栓子",
          "视盘及视网膜其他可解释视力下降的病变",
        ],
        caveat: "早期体征可能不完全；正常或不典型照片不能脱离症状时间线解释。",
      },
      {
        modality: "OCT",
        lookFor: [
          "内层视网膜高反射",
          "内层视网膜增厚",
          "随时间出现的内层萎缩",
          "是否存在其他黄斑结构病变",
        ],
        caveat: "需结合发病时间，避免把慢性萎缩与急性高反射混为同一阶段。",
      },
      {
        modality: "FFA",
        lookFor: ["动脉充盈延迟", "视网膜循环时间异常", "脉络膜灌注线索"],
        caveat: "不得为了获得影像而延误急诊转运和卒中评估。",
      },
    ],
    differentialMatrix: [
      {
        id: "learn-crao-diff-retinal-detachment",
        diagnosis: "视网膜脱离",
        distinguishingFeatures: "可伴闪光、飞蚊与幕帘样视野遮挡，眼底见隆起脱离的视网膜。",
        decisiveCheck: "扩瞳眼底；屈光间质不清时行 B-scan。",
      },
      {
        id: "learn-crao-diff-vitreous-hemorrhage",
        diagnosis: "玻璃体积血",
        distinguishingFeatures: "红光反射与眼底可见度下降，常有基础视网膜血管病线索。",
        decisiveCheck: "裂隙灯、扩瞳检查与必要时 B-scan。",
      },
      {
        id: "learn-crao-diff-naion",
        diagnosis: "非动脉炎性前部缺血性视神经病变",
        distinguishingFeatures: "视盘水肿与相应视野缺损更突出，不以弥漫内层视网膜缺血为主。",
        decisiveCheck: "视盘检查、OCT 和视野（条件允许时）。",
      },
      {
        id: "learn-crao-diff-optic-neuritis",
        diagnosis: "视神经炎",
        distinguishingFeatures: "常见眼球转动痛、色觉异常，眼底可正常或见视盘炎。",
        decisiveCheck: "色觉、视野、视神经影像与神经眼科评估。",
      },
      {
        id: "learn-crao-diff-arteritic",
        diagnosis: "动脉炎性视网膜/视神经缺血",
        distinguishingFeatures: "年龄、全身缺血/炎症症状和视盘/脉络膜灌注线索可提示。",
        decisiveCheck: "立即完成针对巨细胞动脉炎的临床与实验室评估。",
      },
    ],
    treatmentDecisionTree: [
      {
        id: "learn-crao-treatment-triage",
        prompt: "是否为突发无痛性单眼重度视力下降？",
        action:
          "记录最后正常时间，立即进行眼科快速确认并联络院内卒中/急诊通道。",
        nextNodeId: "learn-crao-treatment-confirm",
        evidenceRefIds: ["learn-evidence-crao-emergency"],
      },
      {
        id: "learn-crao-treatment-confirm",
        prompt: "眼科检查是否支持急性视网膜动脉低灌注？",
        action:
          "排除主要模拟诊断；并行评估动脉炎性病因，不因等待非关键影像而延误转运。",
        nextNodeId: "learn-crao-treatment-reperfusion",
        evidenceRefIds: ["learn-evidence-crao-diagnosis"],
      },
      {
        id: "learn-crao-treatment-reperfusion",
        prompt: "是否处于可能考虑急性再灌注的时间范围且无明显禁忌？",
        action:
          "由卒中团队与眼科结合时间窗、禁忌证及当前证据共同评估再灌注策略。",
        nextNodeId: "learn-crao-treatment-prevention",
        evidenceRefIds: ["learn-evidence-crao-uncertainty"],
      },
      {
        id: "learn-crao-treatment-prevention",
        prompt: "急性分诊已完成？",
        action:
          "完成病因学检查、血管危险因素干预与跨学科二级预防，并安排眼科随访。",
        nextNodeId: null,
        evidenceRefIds: ["learn-evidence-crao-prevention"],
      },
    ],
    followUp: [
      "记录视力、瞳孔、眼底和 OCT 的阶段性变化。",
      "追踪卒中病因学检查与可干预危险因素，而不只关注患眼视力。",
      "根据缺血严重度监测眼部并发症。",
      "向学习记录中保留急性处理时间点与证据不确定性。",
    ],
    commonPitfalls: [
      "因无眼痛而安排常规门诊随访。",
      "未记录准确最后正常时间。",
      "为了完成 FFA 等检查而延误急诊协作。",
      "只写“栓塞”而没有评估动脉炎性病因与系统性血管风险。",
      "把仍有争议的急性治疗写成确定有效。",
    ],
    quiz: [
      {
        id: "learn-crao-quiz-1",
        prompt: "CRAO 的首要分诊原则是什么？",
        choices: [
          "一周内复查即可",
          "先完成所有门诊影像再决定",
          "作为眼部卒中急症快速识别和转诊",
          "仅给予屈光矫正",
        ],
        correctChoiceIndex: 2,
        explanation: "AHA 科学声明强调 CRAO 是需要快速分诊的医疗急症。",
      },
      {
        id: "learn-crao-quiz-2",
        prompt: "病史中最关键的时间信息是什么？",
        choices: ["上次验光日期", "最后正常时间", "首次戴镜年龄", "每日屏幕时间"],
        correctChoiceIndex: 1,
        explanation: "精确起病或最后正常时间会影响急症路径与跨学科评估。",
      },
      {
        id: "learn-crao-quiz-3",
        prompt: "急性期 OCT 最常用于观察哪一层面的改变？",
        choices: [
          "内层视网膜高反射和增厚",
          "角膜内皮计数",
          "晶状体混浊分级",
          "房角开放距离",
        ],
        correctChoiceIndex: 0,
        explanation: "CRAO 首先影响内层视网膜灌注，急性 OCT 可出现相应高反射与增厚。",
      },
      {
        id: "learn-crao-quiz-4",
        prompt: "关于急性再灌注治疗，哪项表达更符合证据边界？",
        choices: [
          "所有 CRAO 均有确定获益",
          "任何时间点都不应评估",
          "应由跨学科团队按时间窗、禁忌证和最新证据个体评估",
          "仅凭眼底照片自行决定",
        ],
        correctChoiceIndex: 2,
        explanation: "现有证据仍有限，不能把可能有效写成对所有患者确定有效。",
      },
      {
        id: "learn-crao-quiz-5",
        prompt: "急性眼科确认后，哪项仍是核心工作？",
        choices: [
          "只记录患眼视力",
          "系统性血管病因评估与二级预防",
          "停止与其他科室协作",
          "忽略未报告的全身症状",
        ],
        correctChoiceIndex: 1,
        explanation: "CRAO 预示进一步血管事件风险，需要协作完成病因学评估和二级预防。",
      },
    ],
    blindImageChallenge: {
      modality: "fundus-photography",
      prompt:
        "先描述视网膜颜色、黄斑中心对比、动脉口径和视盘，再给出定位；不要从单个“樱桃红斑”直接跳到病因。",
      answer:
        "合成目标答案：后极部视网膜弥漫苍白、黄斑中心相对樱桃红样、动脉变细，定位于急性视网膜动脉低灌注；病因仍需系统评估。",
      assetPath: null,
    },
    relatedCaseIds: ["case-crao-synthetic"],
    relatedProjectIds: [],
    sourceIds: ["source-aha-crao"],
    evidenceReferences: [
      {
        id: "learn-evidence-crao-emergency",
        sourceId: "source-aha-crao",
        locator: "Abstract: purpose and results",
        supports: "CRAO 属急性缺血性卒中范畴，需要紧急识别和分诊。",
      },
      {
        id: "learn-evidence-crao-diagnosis",
        sourceId: "source-aha-crao",
        locator: "Scientific statement: definitions and diagnosis",
        supports: "突发无痛性视力下降、RAPD、眼底与 OCT 可共同支持诊断并排除模拟病变。",
      },
      {
        id: "learn-evidence-crao-uncertainty",
        sourceId: "source-aha-crao",
        locator: "Abstract: treatment evidence",
        supports: "急性治疗证据有限，部分再灌注策略可能有效但仍需高质量试验。",
      },
      {
        id: "learn-evidence-crao-prevention",
        sourceId: "source-aha-crao",
        locator: "Scientific statement: secondary prevention",
        supports: "需筛查和处理血管危险因素，并由多学科协作完成二级预防。",
      },
    ],
    review: {
      status: "pending",
      reviewedAt: null,
      reviewedBy: null,
      contentUpdatedAt: "2026-09-02",
      educationalOnly: true,
      note: "AHA 科学声明发表于 2021 年；使用前需复核本机构 2026 年卒中流程和更新证据。",
    },
  },
] as const satisfies readonly DiseaseLesson[];
