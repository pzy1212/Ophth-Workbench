export default function Loading() {
  return (
    <div className="route-state" role="status">
      <div className="loading-line loading-line--title" />
      <div className="loading-line loading-line--body" />
      <div className="loading-block" />
      <span className="visually-hidden">正在加载页面</span>
    </div>
  );
}
