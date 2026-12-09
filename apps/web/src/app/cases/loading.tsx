export default function CasesLoading() {
  return (
    <section className="route-state" role="status" aria-live="polite">
      <span className="loading-line loading-line--title" />
      <span className="loading-block" />
      <span className="vh">正在准备病例精读</span>
    </section>
  );
}
