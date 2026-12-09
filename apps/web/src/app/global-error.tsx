"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          color: "#202524",
          background: "#f5f4f0",
          fontFamily:
            'Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif',
        }}
      >
        <main
          style={{
            display: "flex",
            minHeight: "100vh",
            maxWidth: 680,
            justifyContent: "center",
            flexDirection: "column",
            margin: "0 auto",
            padding: 24,
          }}
        >
          <h1 style={{ margin: "8px 0 0", fontSize: 34, lineHeight: 1.25 }}>工作台暂时无法显示</h1>
          <p style={{ maxWidth: 520, margin: "12px 0 24px", color: "#48514f", lineHeight: 1.7 }}>
            重试后仍无法打开时，请刷新页面。
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              width: "fit-content",
              minHeight: 42,
              border: 0,
              borderRadius: 8,
              color: "#fbfaf7",
              background: "#516b80",
              padding: "0 18px",
              font: "inherit",
              fontWeight: 650,
              cursor: "pointer",
            }}
          >
            重试
          </button>
        </main>
      </body>
    </html>
  );
}
