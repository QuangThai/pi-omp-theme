import assert from "node:assert/strict";
import { test } from "node:test";
import { usageFromSession, type SessionUsageSource } from "../extension-src/omp-theme/pi/session-usage.js";

const usage = (input: number, total: number) => ({
	input,
	output: 1,
	cacheRead: 2,
	cacheWrite: 3,
	totalTokens: input + 6,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total },
});

function session(...entries: unknown[]): SessionUsageSource {
	return { getEntries: () => entries } as unknown as SessionUsageSource;
}

test("usage recorded outside messages counts, as in Pi's own footer", () => {
	const totals = usageFromSession(
		session(
			{ type: "message", message: { role: "assistant", usage: usage(100, 0.5) } },
			{ type: "usage", kind: "cache_warm", usage: usage(10, 0.25) },
			{ type: "compaction", usage: usage(1, 0.125) },
			{ type: "message", message: { role: "user" } },
		),
	);
	assert.equal(totals?.inputTokens, 111);
	assert.equal(totals?.outputTokens, 3);
	assert.equal(totals?.cost, 0.875);
});

test("a session whose only usage is a usage entry still reports it", () => {
	assert.equal(usageFromSession(session({ type: "usage", kind: "subagent", usage: usage(10, 0.25) }))?.cost, 0.25);
	assert.equal(usageFromSession(session()), undefined);
});
