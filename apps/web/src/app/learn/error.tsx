"use client";

import { RotateCcw } from "lucide-react";

export default function LearnError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="route-state" role="alert">
      <h1>学习内容暂时无法显示</h1>
      <p>本地记录没有被修改。可以重新读取本页。</p>
      <div className="route-state-actions">
        <button className="btn btn-sm btn-primary" type="button" onClick={reset}><RotateCcw className="i" aria-hidden="true" />重试</button>
      </div>
    </section>
  );
}
