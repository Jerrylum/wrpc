import { describe, it, expect } from 'vitest';
import { parseWRPCMessage } from './utils.js';
import { WRPCRequestSchema } from './messages.js';

describe('parseWRPCMessage', () => {
	it('parses ping without a size cap', () => {
		expect(parseWRPCMessage(JSON.stringify({ kind: 'ping' }))).toEqual({ kind: 'ping' });
	});

	it('parses a request whose JSON is well over a typical RPC budget (no library byte cap)', () => {
		const input = 'x'.repeat(256 * 1024);
		const raw = JSON.stringify({
			kind: 'request',
			id: 'req-1',
			type: 'mutation',
			path: 'judging.completeEngineeringNotebookRubric',
			input
		});
		expect(raw.length).toBeGreaterThan(256 * 1024);
		const parsed = parseWRPCMessage(raw);
		expect(parsed.kind).toBe('request');
		if (parsed.kind === 'request') {
			expect(parsed.input).toHaveLength(256 * 1024);
		}
	});

	it('does not bound request path or id length', () => {
		const path = 'a'.repeat(10_000);
		const id = 'b'.repeat(10_000);
		expect(WRPCRequestSchema.parse({ kind: 'request', id, type: 'query', path, input: null })).toMatchObject({
			path,
			id
		});
	});
});
