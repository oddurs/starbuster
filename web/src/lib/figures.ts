/** A figure that a tracked report may show: an SVG directly inside one run folder. */
const FIGURE_PATH = /^results\/[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9-]*\.svg$/;

export function isFigurePath(relPath: string): boolean {
  return FIGURE_PATH.test(relPath);
}

export function figureHref(relPath: string): string | null {
  return isFigurePath(relPath) ? `/api/figures/${relPath}` : null;
}
