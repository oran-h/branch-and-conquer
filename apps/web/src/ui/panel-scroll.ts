/**
 * Returns every part of the command panel to the top for a new match (#706):
 * the panel's elements outlive the match, and so would their scroll offsets.
 *
 * A hidden part, such as a closed production tab, ignores a scroll write and
 * comes back at its old offset, so hidden parts are shown while they are
 * reset. This all happens in one task, so nothing is painted in between.
 */
export function resetPanelScroll(): void {
  const panel = document.querySelector<HTMLElement>(".sidebar")!;
  const hidden = [...panel.querySelectorAll<HTMLElement>("[hidden]")];
  for (const element of hidden) element.hidden = false;
  for (const element of [panel, ...panel.querySelectorAll("*")])
    element.scrollTop = 0;
  for (const element of hidden) element.hidden = true;
}
