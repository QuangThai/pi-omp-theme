/**
 * Memo for a component that rewrites another component's rows.
 *
 * Pi (1.6+) hands back the same array while a component's rows are unchanged,
 * and skips every container whose children did that. A wrapper that maps the
 * rows into a new array on each frame defeats this: Pi then compares the block
 * line by line, for every block in the transcript. The memo answers with the
 * array built last time while the source array, the width, and `key` (anything
 * else the rows depend on) are the same.
 *
 * Older Pi versions build container rows afresh per frame; there the source
 * never matches and the rows are rebuilt as before.
 */
export type LineCache = (
	source: readonly string[],
	width: number,
	build: () => readonly string[],
	key?: string,
) => readonly string[];

export function createLineCache(): LineCache {
	let last: { source: readonly string[]; width: number; key: string; lines: readonly string[] } | undefined;
	return (source, width, build, key = "") => {
		if (last && last.source === source && last.width === width && last.key === key) return last.lines;
		const lines = build();
		last = { source, width, key, lines };
		return lines;
	};
}
