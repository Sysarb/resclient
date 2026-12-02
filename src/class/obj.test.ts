import { copy, equal, update } from './obj.js';
import type { Definition } from './obj.js';

describe("obj", () => {

	describe("update", () => {

		it("sets defaults for properties missing on the target", () => {
			const target: Record<string, unknown> = {};
			const changed = update(target, {}, {
				str: 'string',
				nstr: '?string',
				num: 'number',
				bool: 'boolean',
				obj: 'object',
				any: 'any'
			});
			expect(target).toEqual({ str: "", nstr: null, num: 0, bool: false, obj: {}, any: null });
			expect(changed).toEqual({ str: undefined, nstr: undefined, num: undefined, bool: undefined, obj: undefined, any: undefined });
		});

		it("uses the default value of the definition", () => {
			const target: Record<string, unknown> = {};
			update(target, {}, { num: { type: 'number', default: 42 } });
			expect(target.num).toBe(42);
		});

		it("does not overwrite existing target values with defaults", () => {
			const target: Record<string, unknown> = { num: 12 };
			const changed = update(target, {}, { num: { type: 'number', default: 42 } });
			expect(target.num).toBe(12);
			expect(changed).toBe(null);
		});

		it("copies source values, returning the old values", () => {
			const target: Record<string, unknown> = { foo: "bar", num: 1 };
			const changed = update(target, { foo: "baz", num: 2 }, { foo: 'string', num: 'number' });
			expect(target).toEqual({ foo: "baz", num: 2 });
			expect(changed).toEqual({ foo: "bar", num: 1 });
		});

		it("returns null when nothing changed", () => {
			const target: Record<string, unknown> = { foo: "bar" };
			expect(update(target, { foo: "bar" }, { foo: 'string' })).toBe(null);
		});

		it("ignores properties not in the definition", () => {
			const target: Record<string, unknown> = {};
			update(target, { foo: "bar", other: true }, { foo: 'string' });
			expect(target).toEqual({ foo: "bar" });
		});

		it("skips source properties that are undefined", () => {
			const target: Record<string, unknown> = { foo: "bar" };
			expect(update(target, { foo: undefined }, { foo: 'string' })).toBe(null);
			expect(target.foo).toBe("bar");
		});

		it("treats a non-object source as empty", () => {
			const target: Record<string, unknown> = {};
			update(target, null, { foo: 'string' });
			expect(target).toEqual({ foo: "" });
			update(target, "not an object", { foo: 'string' });
			expect(target).toEqual({ foo: "" });
		});

		it("sets the value on the target property name given by the definition", () => {
			const target: Record<string, unknown> = {};
			update(target, { foo: "bar" }, { foo: { type: 'string', property: '_foo' } });
			expect(target).toEqual({ _foo: "bar" });
		});

		it("throws on an invalid definition", () => {
			expect(() => update({}, {}, null as unknown as Definition)).toThrow("Invalid definition");
			expect(() => update({}, {}, { foo: 'unknown' } as unknown as Definition)).toThrow("Invalid definition type: unknown");
		});

		it("throws on a value of the wrong type in strict mode", () => {
			expect(() => update({}, { foo: 42 }, { foo: 'string' })).toThrow("Not a string");
			expect(() => update({}, { foo: true }, { foo: 'number' })).toThrow("Not a number");
			expect(() => update({}, { foo: 1 }, { foo: 'boolean' })).toThrow("Not a boolean");
			expect(() => update({}, { foo: null }, { foo: 'object' })).toThrow("Not an object");
			expect(() => update({}, { foo: {} }, { foo: 'function' })).toThrow("Not a function");
		});

		it("ignores a value of the wrong type in non-strict mode", () => {
			const target: Record<string, unknown> = {};
			update(target, { foo: 42 }, { foo: 'string' }, false);
			expect(target.foo).toBe("");
		});

		it("accepts null for nullable types", () => {
			const target: Record<string, unknown> = { s: "a", n: 1, b: true, o: {}, f: () => {} };
			update(target, { s: null, n: null, b: null, o: null, f: null }, {
				s: '?string',
				n: '?number',
				b: '?boolean',
				o: '?object',
				f: '?function'
			});
			expect(target).toEqual({ s: null, n: null, b: null, o: null, f: null });
		});

		it("rejects other types for nullable types", () => {
			expect(() => update({}, { foo: 42 }, { foo: '?string' })).toThrow("Not a string or null");
			expect(() => update({}, { foo: true }, { foo: '?number' })).toThrow("Not a number or null");
			expect(() => update({}, { foo: 1 }, { foo: '?boolean' })).toThrow("Not a boolean or null");
			expect(() => update({}, { foo: 1 }, { foo: '?object' })).toThrow("Not an object or null");
			expect(() => update({}, { foo: 1 }, { foo: '?function' })).toThrow("Not a function or null");
		});

		it("accepts any value for the any type", () => {
			const target: Record<string, unknown> = {};
			const value = { foo: [ 1, 2 ] };
			update(target, { foo: value }, { foo: 'any' });
			expect(target.foo).toBe(value);
		});

		describe("string conversion", () => {

			it.each([
				[ 'number', "42", 42 ],
				[ 'number', "-1.5", -1.5 ],
				[ '?number', "12", 12 ],
				[ '?number', "null", null ],
				[ '?number', "", null ],
				[ 'boolean', "true", true ],
				[ 'boolean', "YES", true ],
				[ 'boolean', "1", true ],
				[ 'boolean', "false", false ],
				[ 'boolean', "no", false ],
				[ 'boolean', "0", false ],
				[ '?boolean', "true", true ],
				[ '?boolean', "false", false ],
				[ '?boolean', "null", null ],
				[ 'string', "foo", "foo" ],
				[ '?string', "null", "null" ],
				[ 'object', '{"foo":"bar"}', { foo: "bar" } ],
				[ '?object', 'null', null ],
				[ '?function', "() => {}", null ]
			] as const)("converts %s from %j", (type, value, expected) => {
				const target: Record<string, unknown> = {};
				update(target, { foo: value }, { foo: type });
				expect(target.foo).toEqual(expected);
			});

			it("does not evaluate functions from strings", () => {
				const target: Record<string, unknown> = {};
				update(target, { foo: "alert(1)" }, { foo: 'function' });
				expect(typeof target.foo).toBe('function');
				expect((target.foo as () => unknown)()).toBe(undefined);
			});

			it.each([
				[ 'number', "abc", "Not a number format" ],
				[ '?number', "abc", "Not a number format" ],
				[ 'boolean', "maybe", "Not a boolean format" ],
				[ '?boolean', "maybe", "Not a nullable boolean format" ],
				[ 'object', "{invalid", undefined ]
			] as const)("throws converting %s from %j", (type, value, message) => {
				expect(() => update({}, { foo: value }, { foo: type })).toThrow(message);
			});
		});

		it("applies the filter before type assertion", () => {
			const target: Record<string, unknown> = {};
			update(target, { foo: 21 }, { foo: { type: 'number', filter: (v: number) => v * 2 } });
			expect(target.foo).toBe(42);
		});

		it("applies the definition assertion", () => {
			const def: Definition = {
				foo: {
					type: 'number',
					assert: (v: number) => {
						if (v < 0) throw new Error("Negative");
					}
				}
			};
			const target: Record<string, unknown> = {};
			update(target, { foo: 1 }, def);
			expect(target.foo).toBe(1);
			expect(() => update(target, { foo: -1 }, def)).toThrow("Negative");
			expect(target.foo).toBe(1);
		});
	});

	describe("copy", () => {

		it("returns a copy based on the definition", () => {
			const source = { foo: "bar", num: 42, other: true };
			const c = copy(source, { foo: 'string', num: 'number' });
			expect(c).toEqual({ foo: "bar", num: 42 });
			expect(c).not.toBe(source);
		});

		it("ignores invalid values by default", () => {
			expect(copy({ num: "abc" }, { num: 'number' })).toEqual({ num: 0 });
		});

		it("throws on invalid values in strict mode", () => {
			expect(() => copy({ num: "abc" }, { num: 'number' }, true)).toThrow();
		});
	});

	describe("equal", () => {

		it.each([
			[ 1, 1, true ],
			[ "a", "a", true ],
			[ null, null, true ],
			[ 1, "1", false ],
			[ null, {}, false ],
			[ {}, null, false ],
			[ { a: 1, b: 2 }, { b: 2, a: 1 }, true ],
			[ { a: { b: [ 1, 2 ] } }, { a: { b: [ 1, 2 ] } }, true ],
			[ { a: 1 }, { a: 1, b: 2 }, false ],
			[ { a: 1 }, { b: 1 }, false ],
			[ { a: 1 }, { a: 2 }, false ]
		])("equal(%j, %j) is %s", (a, b, expected) => {
			expect(equal(a, b)).toBe(expected);
		});
	});
});
