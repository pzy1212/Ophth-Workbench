import { wardEncounters, type WardEncounter } from "@ophth-workbench/shared";
import { describe, expect, it } from "vitest";
import { filterWardWork, isWardRecognition, parseWardTable, selectedWardInputs, wardWeekday, wardWorkCounts, type WardDraft } from "./ward-import";
import { createWardCsv, shiftWardPeriod } from "./ward-data";

const draft: WardDraft = { key: "synthetic-row", patientName: "模拟患者甲", primaryDiagnosis: "合成诊断", supervisingProfessor: "模拟教授甲", roles: [] };
const base = wardEncounters[0]!;

describe("personal Ward table import", () => {
  it("reads dated headers and compact pasted columns", () => {
    expect(parseWardTable("2026.10.22 手术日\n姓名\t诊断\t主刀教授\n模拟患者甲\t合成诊断\t模拟教授甲"))
      .toEqual({ date: "2026-10-22", rows: [{ patientName: draft.patientName, primaryDiagnosis: draft.primaryDiagnosis, supervisingProfessor: draft.supervisingProfessor }] });
    expect(parseWardTable("模拟患者甲\t合成诊断\t模拟教授甲").date).toBeNull();
    expect(parseWardTable("日间\t模拟患者甲\t女\t42\t合成诊断\t\t模拟教授甲\t合成操作").rows[0]).toEqual(expect.objectContaining({ supervisingProfessor: "模拟教授甲" }));
    expect(() => parseWardTable("不是表格")).toThrow();
    expect(() => parseWardTable(Array(201).fill("模拟患者甲\t合成诊断\t模拟教授甲").join("\n"))).toThrow();
  });

  it("uses the operating professor even when 管床 occurs earlier or later in the table", () => {
    for (const table of [
      "姓名\t诊断\t管床\t手术医生\n模拟患者甲\t合成诊断\t模拟管床甲\t模拟教授甲",
      "姓名\t诊断\t手术医生\t管床\n模拟患者甲\t合成诊断\t模拟教授甲\t模拟管床甲",
    ]) expect(parseWardTable(table).rows[0]?.supervisingProfessor).toBe("模拟教授甲");
  });

  it("keeps only checked rows, supports both roles, and leaves unchecked OCR omissions alone", () => {
    const inputs = selectedWardInputs("2026-10-22", [
      { ...draft, roles: ["first-assistant", "primary-care"] },
      { ...draft, key: "unselected", patientName: "", supervisingProfessor: "" },
    ]);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ role: "primary-care", roles: ["primary-care", "first-assistant"], supervisingProfessor: "模拟教授甲" });
    expect(() => selectedWardInputs("2026-10-22", [draft])).toThrow("勾选");
    expect(() => selectedWardInputs("2026-02-30", [{ ...draft, roles: ["primary-care"] }])).toThrow("日期");
    expect(() => selectedWardInputs("2026-10-22", [{ ...draft, patientName: "", roles: ["primary-care"] }])).toThrow("补全");
  });

  it("accepts editable missing OCR fields but rejects invalid response shapes", () => {
    expect(isWardRecognition({ date: null, rows: [{ ...draft, patientName: "", confidence: 0.2 }] })).toBe(true);
    for (const value of [{ date: null, rows: [] }, { date: "2026-02-30", rows: [draft] }, { date: null, rows: [{ ...draft, confidence: NaN }] }, { date: null, rows: [{ ...draft, supervisingProfessor: 123 }] }]) expect(isWardRecognition(value)).toBe(false);
  });

  it("combines professor and weekday filters, counting a patient once and both roles separately", () => {
    const records: WardEncounter[] = [
      { ...base, id: "synthetic-1", date: "2026-10-22", supervisingProfessor: "模拟教授甲", role: "primary-care", roles: ["primary-care", "first-assistant"] },
      { ...base, id: "synthetic-2", date: "2026-10-23", supervisingProfessor: "模拟教授甲", role: "first-assistant" },
      { ...base, id: "synthetic-3", date: "2026-10-22", supervisingProfessor: "模拟教授乙", role: "primary-care" },
    ];
    expect(wardWeekday("2026-10-22")).toBe(4);
    expect(filterWardWork(records, "模拟教授甲", "4").map((record) => record.id)).toEqual(["synthetic-1"]);
    expect(wardWorkCounts(records)).toEqual({ total: 3, primaryCare: 2, firstAssistant: 2 });
    expect(createWardCsv([records[0]!])).toContain('"模拟教授甲"');
    expect(createWardCsv([records[0]!])).toContain('"管床 / 一助"');
  });

  it("navigates full months safely from the last day of a month", () => {
    expect(shiftWardPeriod("2026-01-31", "month", 1)).toBe("2026-02-01");
    expect(shiftWardPeriod("2027-01-31", "month", -1)).toBe("2026-12-01");
    expect(shiftWardPeriod("2026-10-22", "week", -1)).toBe("2026-10-15");
  });
});
