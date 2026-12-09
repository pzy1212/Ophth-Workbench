"use client";

import { CircleAlert, RotateCcw } from "lucide-react";
import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="route-state route-state--center" aria-labelledby="error-title">
      <span className="empty-state-icon"><CircleAlert size={20} aria-hidden="true" /></span>
      <h1 id="error-title">页面暂时无法打开</h1>
      <div className="route-state-actions">
        <button className="primary-button" type="button" onClick={reset}>
          <RotateCcw size={16} aria-hidden="true" /> 重试
        </button>
        <Link className="secondary-button" href="/">返回今日概览</Link>
      </div>
    </section>
  );
}
