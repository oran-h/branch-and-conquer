/**
 * Phone mode, portrait: the command panel is a bottom sheet (see
 * styles/phone-mode-portrait.css). Its handle opens and closes it. The
 * attribute only matters to those rules; elsewhere the handle is hidden and
 * the sidebar is a normal column.
 */
export function bindSidebarSheet(): void {
  const sidebar = document.querySelector<HTMLElement>(".sidebar");
  const handle = document.querySelector<HTMLButtonElement>("#sheet-handle");
  if (!sidebar || !handle) return;
  const show = (open: boolean) => {
    sidebar.dataset.sheet = open ? "open" : "closed";
    handle.setAttribute("aria-expanded", String(open));
  };
  show(false);
  handle.addEventListener("click", () =>
    show(sidebar.dataset.sheet !== "open"),
  );
}
