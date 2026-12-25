// Pi skips a transcript block that hands back the array it returned last frame.
// The theme's wrappers rewrite Pi's rows, so they must keep their own array
// while nothing changed, and let go of it as soon as something did.

import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
	AssistantMessageComponent,
	BashExecutionComponent,
	BranchSummaryMessageComponent,
	CompactionSummaryMessageComponent,
	createBashToolDefinition,
	createReadToolDefinition,
	CustomMessageComponent,
	initTheme,
	SkillInvocationMessageComponent,
	ToolExecutionComponent,
	UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import {
	decorateMessageRender,
	decorateMessageUpdate,
	decorateUserMessageRebuild,
	type MessageDecorationSnapshot,
	setMessageDecorationStyle,
} from "../extension-src/omp-theme/features/messages/index.js";
import { setSpecialBlockTheme } from "../extension-src/omp-theme/features/messages/special-blocks.js";
import { setBashExecutionTheme } from "../extension-src/omp-theme/features/tools/bash-execution.js";
import { createToolDecorationOwner } from "../extension-src/omp-theme/features/tools/index.js";
import { disposePiCompatibilityProbe, probePiCompatibility } from "../extension-src/omp-theme/pi/compatibility-probe.js";
import { stripAnsi } from "../extension-src/omp-theme/shared/ansi.js";
import { setBoxChrome } from "../extension-src/omp-theme/shared/box.js";
import { createLineCache } from "../extension-src/omp-theme/shared/line-cache.js";

const markers: MessageDecorationSnapshot = {
	assistantPrefix: "",
	assistantEnabled: false,
	collapseHiddenThinking: false,
	hideInterimText: false,
	assistantMarker: true,
};

type Child = { render(width: number): readonly string[] };

before(() => {
	initTheme("dark", false);
});

function assertReused(child: Child, label: string): void {
	const first = child.render(80);
	assert.ok(first.length > 0, label);
	assert.equal(child.render(80), first, `${label}: an unchanged frame returns the same array`);
	assert.notEqual(child.render(60), first, `${label}: a new width is laid out again`);
}

test("the line cache rebuilds on a new source, width, or key only", () => {
	const cached = createLineCache();
	const source = ["row"];
	const first = cached(source, 10, () => ["a"], "k");
	assert.equal(cached(source, 10, () => ["b"], "k"), first);
	assert.deepEqual(cached(["row"], 10, () => ["c"], "k"), ["c"]);
	assert.deepEqual(cached(source, 11, () => ["d"], "k"), ["d"]);
	assert.deepEqual(cached(source, 11, () => ["e"], "other"), ["e"]);
});

test("a marked prompt reuses its rows and follows a theme change", (t) => {
	t.after(() => setMessageDecorationStyle({ theme: undefined }));
	const component = new UserMessageComponent("please check the build");
	const { rebuild } = UserMessageComponent.prototype as unknown as { rebuild: unknown };
	decorateUserMessageRebuild(rebuild, component, [], markers);
	const child = component.children[0] as Child;
	assertReused(child, "prompt");
	const before = child.render(80);
	setMessageDecorationStyle({ theme: { fg: (_color, text) => `\x1b[35m${text}\x1b[39m` } });
	const after = child.render(80);
	assert.notEqual(after, before);
	assert.ok(after[0]?.includes("\x1b[35m❯"), "the marker takes the new theme's colour");
});

test("a marked answer reuses its rows and repaints streamed text", () => {
	const component = new AssistantMessageComponent(undefined, false);
	const update = (text: string) =>
		decorateMessageUpdate(
			AssistantMessageComponent.prototype.updateContent,
			component,
			[{ role: "assistant", content: [{ type: "text", text }], stopReason: "stop", timestamp: 1 }, true],
			markers,
		);
	update("It builds.");
	const { contentContainer } = component as unknown as { contentContainer: { children: Child[] } };
	assertReused(contentContainer.children.at(-1) as Child, "answer");
	update("It builds. And the tests pass.");
	assert.match(stripAnsi(component.render(80).join("\n")), /● It builds\. And the tests pass\./);
});

for (const chrome of ["boxed", "inline"] as const) {
	test(`settled tool blocks reuse their rows (${chrome})`, (t) => {
		const owner = createToolDecorationOwner({ style: "compact-box" });
		const prototype = ToolExecutionComponent.prototype as unknown as Record<string, unknown>;
		const natives = { getCallRenderer: prototype.getCallRenderer, getResultRenderer: prototype.getResultRenderer };
		prototype.getCallRenderer = function (this: object, ...args: unknown[]) {
			return owner.decorateToolRendererSelection("tool-call-renderer", natives.getCallRenderer, this, args);
		};
		prototype.getResultRenderer = function (this: object, ...args: unknown[]) {
			return owner.decorateToolRendererSelection("tool-result-renderer", natives.getResultRenderer, this, args);
		};
		setBoxChrome(chrome);
		t.after(() => {
			Object.assign(prototype, natives);
			owner.dispose();
			setBoxChrome("boxed");
		});
		const cwd = process.cwd();
		const ui = { requestRender() {} } as never;
		const cases = [
			["bash", { command: "npm test" }, createBashToolDefinition(cwd)],
			["read", { path: "src/auth.ts" }, createReadToolDefinition(cwd)],
		] as const;
		for (const [name, args, definition] of cases) {
			const tool = new ToolExecutionComponent(name, `reuse-${chrome}-${name}`, args, {}, definition as never, ui, cwd);
			tool.markExecutionStarted();
			tool.setArgsComplete();
			tool.updateResult({ content: [{ type: "text", text: "first\nsecond" }], isError: false }, false);
			for (const width of [80, 60]) {
				const first = tool.render(width);
				assert.ok(first.length > 0);
				assert.equal(tool.render(width), first, `${name}: an unchanged frame returns the same array`);
			}
		}
	});
}

test("the assistant gutter prefix reuses its rows", () => {
	const component = new AssistantMessageComponent(
		{ role: "assistant", content: [{ type: "text", text: "It builds." }], stopReason: "stop", timestamp: 1 } as never,
		false,
	);
	const { render } = AssistantMessageComponent.prototype;
	const snapshot = { ...markers, assistantMarker: false, assistantEnabled: true, assistantPrefix: "│ " };
	assertReused(
		{ render: (width) => decorateMessageRender(render, component, [width], snapshot) as readonly string[] },
		"prefixed answer",
	);
});

test("the installed Pi's own special blocks and user bash render through the patches", (t) => {
	const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };
	setSpecialBlockTheme(theme);
	setBashExecutionTheme(theme);
	const report = probePiCompatibility("test");
	t.after(() => {
		assert.equal(disposePiCompatibilityProbe(report).complete, true);
		setSpecialBlockTheme(undefined);
		setBashExecutionTheme(undefined);
	});
	const bash = new BashExecutionComponent("npm test", { requestRender() {} } as never);
	bash.appendOutput("12 passed");
	bash.setComplete(0, false);
	const summary = { summary: "Fixed the expiry check.", timestamp: 1 };
	const blocks: Array<[string, Child, RegExp]> = [
		["compaction", new CompactionSummaryMessageComponent({ ...summary, role: "compactionSummary", tokensBefore: 10_000 }), /╭.*Compact/i],
		["branch", new BranchSummaryMessageComponent({ ...summary, role: "branchSummary", fromId: "x" }), /╭.*Branch/i],
		["skill", new SkillInvocationMessageComponent({ name: "release", location: "x", content: "Run it.", userMessage: undefined }), /╭.*release/i],
		["custom", new CustomMessageComponent({ role: "custom", customType: "note", content: "hello", display: true, timestamp: 1 }), /╭.*note/i],
		["bash", bash, /╭.*Bash/],
	];
	for (const [name, block, title] of blocks) {
		const rows = block.render(80).map(stripAnsi);
		assert.ok(rows.some((row) => title.test(row)), `${name}:\n${rows.join("\n")}`);
		assert.ok(rows.some((row) => /╰.*╯/.test(row)), `${name} closes its frame`);
	}
});
