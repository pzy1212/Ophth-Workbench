import type { ProjectStatus } from "@ophth-workbench/shared";

export function projectStatusTone(status: ProjectStatus, blocked: boolean) {
  if (blocked || status === "revision") return "warning";
  if (status === "accepted" || status === "proof" || status === "published") return "success";
  if (status === "analysis" || status === "coauthor-review" || status === "under-review") return "info";
  return "neutral";
}
