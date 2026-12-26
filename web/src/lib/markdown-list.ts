/** Read the Markdown list that starts at `start`. An indented line continues the item above it. */
export function collectListItems(
  lines: readonly string[],
  start: number,
  marker: RegExp
): { items: string[]; next: number } {
  const items: string[] = [];
  let i = start;
  while (i < lines.length) {
    const cur = lines[i].trim();
    if (marker.test(cur)) {
      items.push(cur.replace(marker, ""));
    } else if (cur && /^\s/.test(lines[i]) && items.length > 0) {
      items[items.length - 1] += ` ${cur}`;
    } else if (cur || !marker.test(lines[i + 1]?.trim() ?? "")) {
      break;
    }
    i += 1;
  }
  return { items, next: i };
}
