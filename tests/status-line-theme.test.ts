import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveConfigDetailed } from "../extension-src/omp-theme/domain/config-normalization.js";
import { installStatusLine } from "../extension-src/omp-theme/features/status-line/index.js";
import { stripAnsi } from "../extension-src/omp-theme/shared/ansi.js";

type Row = { render(width: number): string[]; invalidate(): void };

test("the status row follows a theme switch while its text stays the same", () => {
	const { config } = resolveConfigDetailed({ global: { preset: "claude-code" }, projectTrusted: true });
	const widgets = new Map<string, unknown>();
	const installation = installStatusLine({
		host: { setWidget: (key, content) => widgets.set(key, content), setFooter: () => {} },
		config,
		generation: 1,
		initialSnapshot: { model: "gpt-6-astra", cwd: "D:/work/project" },
	});
	try {
		// Pi hands out one theme object for good and swaps the colours behind it.
		let color = 31;
		const theme = { fg: (_color: string, text: string) => `\x1b[${color}m${text}\x1b[39m` };
		const row = (widgets.get(installation.primaryKey) as (tui: object, theme: object) => Row)({}, theme);
		const before = row.render(80);
		assert.ok(before[0]?.includes("\x1b[31m"));
		assert.equal(row.render(80), before, "an unchanged frame reuses the row");

		color = 32;
		row.invalidate();
		const [after] = row.render(80);
		assert.ok(after?.includes("\x1b[32m"), "the new colours are used");
		assert.ok(!after?.includes("\x1b[31m"), "no old colour is left");
		assert.equal(stripAnsi(after ?? ""), stripAnsi(before[0] ?? ""));
	} finally {
		installation.dispose();
	}
});
