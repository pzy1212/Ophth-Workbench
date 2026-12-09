# `@ophth-workbench/ui`

Ophth Workbench 的基础 React 组件。2026-11-10 起应用使用「光谱 Spectrum」：`styles.css` 里原有的 `--color-*` / `--ow-*` 语义变量桥接到光谱 token（见 `docs/DESIGN_SYSTEM.md`），组件随之换装；保持清晰层级和可见键盘焦点。

## 使用

应用入口只需导入一次样式：

```tsx
import "@ophth-workbench/ui/styles.css";
```

随后按需组合组件：

```tsx
import { Badge, Button, SectionHeader } from "@ophth-workbench/ui";

export function ProjectHeading() {
  return (
    <SectionHeader
      eyebrow="科研项目"
      title="角膜影像队列"
      description="最后更新于今天 09:40"
      actions={<Button>记录下一步</Button>}
    />
  );
}
```

样式公开 `--color-*` 语义 token，宿主应用可按同一语义覆盖；尺寸、间距等 `--ow-*` 变量只供组件内部使用。组件自身不设置页面背景、字体或全局元素样式。浅色 token 不使用纯白大面积背景，强调色只来自同一 muted teal 色族；状态色只用于反馈。将 `data-ow-theme="dark"` 放在应用容器上可启用配套深色 token。

`IconButton` 的 `label` 和 `ProgressBar` 的可访问名称是必填约束；图标按钮不能只依靠图形传达含义。
