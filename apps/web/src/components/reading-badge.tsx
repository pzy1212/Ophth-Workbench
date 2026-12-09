import type { ReadingKind, ReadingStatus } from "@ophth-workbench/shared";
import { Bookmark, Check } from "lucide-react";

/** 阅读状态：未读 / 进行中 / 已完成，收藏另加一枚。 */
export function ReadingBadge({
  kind,
  status,
  bookmarked = false,
}: {
  kind: ReadingKind;
  status: ReadingStatus;
  bookmarked?: boolean;
}) {
  return (
    <>
      {status === "completed" ? (
        <span className="pill ok"><Check className="i" aria-hidden="true" />已完成</span>
      ) : status === "in-progress" ? (
        <span className="pill info dot">进行中</span>
      ) : (
        <span className="pill line">{kind === "case" ? "未读" : "待学习"}</span>
      )}
      {bookmarked ? <span className="pill warn"><Bookmark className="i" fill="currentColor" aria-hidden="true" />已收藏</span> : null}
    </>
  );
}
