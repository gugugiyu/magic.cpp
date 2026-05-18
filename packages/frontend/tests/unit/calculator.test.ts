import { describe, it, expect, vi } from 'vitest';
import { normalizeCalculatorExpression } from '$lib/utils/formatters';
import { AgenticBuiltinToolExecutor } from '$lib/services/agentic/agentic-builtin-tools.service';

vi.mock('$lib/stores/server-endpoint.svelte', () => ({ serverEndpointStore: {} }));
vi.mock('$lib/stores/run-command-session.svelte', () => ({ runCommandSessionStore: {} }));
vi.mock('$lib/stores/subagent-config.svelte', () => ({ subagentConfigStore: {} }));
vi.mock('$lib/stores/subagent-session.svelte', () => ({ subagentSessionStore: {} }));
vi.mock('$lib/stores/model-capabilities.svelte', () => ({ modelCapabilityStore: {} }));
vi.mock('$lib/stores/skills.svelte', () => ({ skillsStore: {} }));
vi.mock('$lib/stores/todos.svelte', () => ({ todoStore: {} }));
vi.mock('$lib/services/database.service', () => ({ DatabaseService: {} }));

async function calc(expression: string): Promise<string> {
	const result = await AgenticBuiltinToolExecutor.executeBuiltinTool(
		'calculator',
		JSON.stringify({ expression }),
		'',
		''
	);
	return result.content;
}

async function calcError(expression: string): Promise<string> {
	const result = await calc(expression);
	expect(result).toMatch(/^Error:/);
	return result;
}

async function calcSuccess(expression: string): Promise<string> {
	const result = await calc(expression);
	expect(result).not.toMatch(/^Error:/);
	return result;
}

describe('normalizeCalculatorExpression', () => {
	it('strips Math. prefix', () => {
		expect(normalizeCalculatorExpression('Math.sqrt(81)')).toBe('sqrt(81)');
	});

	it('converts unicode multiplication, subtraction, division', () => {
		expect(normalizeCalculatorExpression('10 × 5 − 12 ÷ 4')).toBe('10 * 5 - 12 / 4');
	});

	it('converts ^ to **', () => {
		expect(normalizeCalculatorExpression('2^8')).toBe('2**8');
	});

	it('adds implicit multiplication for digit-paren', () => {
		expect(normalizeCalculatorExpression('3(4 + 5)')).toBe('3*(4 + 5)');
	});

	it('adds implicit multiplication for digit-letter', () => {
		expect(normalizeCalculatorExpression('2pi')).toBe('2*pi');
	});

	it('converts natural language words to operators', () => {
		expect(normalizeCalculatorExpression('5 plus 3')).toBe('5 + 3');
		expect(normalizeCalculatorExpression('10 minus 4')).toBe('10 - 4');
		expect(normalizeCalculatorExpression('3 times 7')).toBe('3 * 7');
		expect(normalizeCalculatorExpression('8 multiplied by 2')).toBe('8 * 2');
		expect(normalizeCalculatorExpression('9 divided by 3')).toBe('9 / 3');
	});

	it('converts π to pi', () => {
		expect(normalizeCalculatorExpression('π')).toBe('pi');
	});

	it('handles mixed normalization', () => {
		expect(normalizeCalculatorExpression('Math.sin(π / 2)')).toBe('sin(pi / 2)');
	});
});

describe('validateCalculatorExpression', () => {
	it('rejects unknown identifiers', () => {
		expect(() => AgenticBuiltinToolExecutor.validateCalculatorExpression('x + 5')).toThrow(
			'unknown identifier'
		);
		expect(() => AgenticBuiltinToolExecutor.validateCalculatorExpression('5 + abc')).toThrow(
			'unknown identifier'
		);
		expect(() => AgenticBuiltinToolExecutor.validateCalculatorExpression('alert(1)')).toThrow(
			'unknown identifier'
		);
	});

	it('rejects assignments', () => {
		expect(() => AgenticBuiltinToolExecutor.validateCalculatorExpression('x = 5')).toThrow(
			'invalid characters'
		);
	});

	it('rejects invalid characters', () => {
		expect(() =>
			AgenticBuiltinToolExecutor.validateCalculatorExpression('constructor("return process")()')
		).toThrow('invalid characters');
	});

	it('accepts valid math expressions', () => {
		expect(() =>
			AgenticBuiltinToolExecutor.validateCalculatorExpression('sqrt(pow(3, 2) + pow(4, 2))')
		).not.toThrow();
		expect(() => AgenticBuiltinToolExecutor.validateCalculatorExpression('2 + 2')).not.toThrow();
	});
});

describe('calculator execution - success cases', () => {
	const cases: [string, string | number][] = [
		['2 + 2', 4],
		['sqrt(144)', 12],
		['Math.sqrt(81)', 9],
		['sin(pi / 2)', 1],
		['cos(0) + tan(pi / 4)', 2],
		['pow(2, 10)', 1024],
		['2^8', 256],
		['3(4 + 5)', 27],
		['2pi', '6.283185307179586'],
		['10 × 5 − 12 ÷ 4', 47],
		['round(3.1415926 * 100) / 100', 3.14],
		['max(5, 12, -3, 99)', 99],
		['min(5, 12, -3, 99)', -3],
		['abs(-42)', 42],
		['log(e)', 1],
		['sqrt(pow(3, 2) + pow(4, 2))', 5],
		['((15 + 5) * 3) / 2', 30],
		['cbrt(125)', 5],
		['floor(9.99) + ceil(1.01)', 11],
		['sign(-12345)', -1]
	];

	for (const [input, expected] of cases) {
		it(`"${input}" → ${expected}`, async () => {
			expect(await calcSuccess(input)).toBe(String(expected));
		});
	}
});

describe('calculator execution - safety / failure cases', () => {
	it('rejects unknown identifier: x + 5', async () => {
		expect(await calcError('x + 5')).toContain('unknown identifier');
	});

	it('rejects process.exit()', async () => {
		expect(await calcError('process.exit()')).toContain('unknown identifier');
	});

	it('rejects while(true){}', async () => {
		expect(await calcError('while(true){}')).toContain('invalid characters');
	});

	it('rejects Math.constructor injection', async () => {
		expect(await calcError('Math.constructor("return process")()')).toContain('invalid characters');
	});

	it('rejects unterminated expression: sqrt(', async () => {
		const result = await calc('sqrt(');
		expect(result).toMatch(/^Error:/);
	});

	it('rejects unknown identifier: 5 + abc', async () => {
		expect(await calcError('5 + abc')).toContain('unknown identifier');
	});

	it('rejects invalid syntax: 2 ** ** 3', async () => {
		const result = await calc('2 ** ** 3');
		expect(result).toMatch(/^Error:/);
	});

	it('rejects alert(1)', async () => {
		expect(await calcError('alert(1)')).toContain('unknown identifier');
	});

	it('rejects array literal: [1,2,3]', async () => {
		expect(await calcError('[1,2,3]')).toContain('invalid characters');
	});

	it('rejects division by zero: 1 / 0', async () => {
		const result = await calc('1 / 0');
		expect(result).toContain('did not produce a finite number');
	});
});
