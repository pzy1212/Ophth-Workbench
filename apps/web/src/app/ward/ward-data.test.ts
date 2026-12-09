import { wardEncounters, type WardEncounter } from "@ophth-workbench/shared";
import { describe, expect, it } from "vitest";

import { createWardCsv, getWardPeriodBounds, isWardDate, selectWardEncounters } from "./ward-data";

const encounter = wardEncounters[0]!;

describe("Ward report periods", () => {
  it("uses a complete Monday–Sunday week across month and year boundaries", () => {
    expect(getWardPeriodBounds("2026-09-02", "week")).toEqual({ start: "2026-08-31", end: "2026-09-06" });
    expect(getWardPeriodBounds("2027-01-03", "week")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(getWardPeriodBounds("2027-01-04", "week")).toEqual({ start: "2027-01-04", end: "2027-01-10" });
  });

  it("uses the whole selected month, including leap days", () => {
    expect(getWardPeriodBounds("2028-02-12", "month")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(getWardPeriodBounds("2026-02-28", "month")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(getWardPeriodBounds("2026-12-31", "month")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(getWardPeriodBounds("2026-09-02", "day")).toEqual({ start: "2026-09-02", end: "2026-09-02" });
  });

  it("validates actual calendar dates instead of accepting rolled-over days", () => {
    expect(isWardDate("2028-02-29")).toBe(true);
    for (const date of ["2026-02-29", "2026-04-31", "2026-13-01", "2026-9-2", "", "invalid"]) {
      expect(isWardDate(date)).toBe(false);
    }
  });

  it("includes both bounds and orders backfilled records by encounter date before creation time", () => {
    const records: WardEncounter[] = [
      { ...encounter, id: "ward-synthetic-backfill", date: "2026-08-31", createdAt: "2026-09-12T10:00:00Z" },
      { ...encounter, id: "ward-synthetic-sunday", date: "2026-09-06", createdAt: "2026-09-06T10:00:00Z" },
      { ...encounter, id: "ward-synthetic-next-week", date: "2026-09-07" },
      { ...encounter, id: "ward-synthetic-previous-week", date: "2026-08-30" },
    ];
    const ids = selectWardEncounters(records, getWardPeriodBounds("2026-09-02", "week")).map((item) => item.id);
    expect(ids).toEqual(["ward-synthetic-sunday", "ward-synthetic-backfill"]);
    expect(records[0]?.id).toBe("ward-synthetic-backfill");
  });

  it("compares creation instants consistently across ISO timestamp offsets", () => {
    const records: WardEncounter[] = [
      { ...encounter, id: "ward-synthetic-shanghai", date: "2026-09-02", createdAt: "2026-09-02T11:00:00+08:00" },
      { ...encounter, id: "ward-synthetic-utc", date: "2026-09-02", createdAt: "2026-09-02T05:00:00Z" },
    ];
    expect(selectWardEncounters(records, getWardPeriodBounds("2026-09-02", "day")).map((item) => item.id))
      .toEqual(["ward-synthetic-utc", "ward-synthetic-shanghai"]);
  });
});

describe("Local Ward CSV reports", () => {
  it("preserves quotes, commas, newlines and null cells without exposing internal IDs", () => {
    const csv = createWardCsv([{
      ...encounter,
      patientName: '模拟患者 "CSV,001"',
      note: "合成首行\n合成第二行",
      procedure: null,
    }]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"模拟患者 ""CSV,001"""');
    expect(csv).toContain('"","合成首行\n合成第二行"');
    expect(csv).not.toContain(encounter.id);
    expect(csv).not.toContain("undefined");
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it.each(["=1+1", "+1+1", "-1+1", "@SUM(1)", "  =1+1", "\tformula", "\nformula"])(
    "keeps spreadsheet formula-like text inert: %j",
    (note) => {
      const csv = createWardCsv([{ ...encounter, note }]);
      expect(csv).toContain(`"'${note}"`);
    },
  );
});
