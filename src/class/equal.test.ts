import equal from './equal.js';

describe("equal", () => {

	it.each([
		[ 1, 1, true ],
		[ "foo", "foo", true ],
		[ null, null, true ],
		[ undefined, undefined, true ],
		[ 1, 2, false ],
		[ 0, false, false ],
		[ null, undefined, false ],
		[ null, {}, false ],
		[ {}, {}, true ],
		[ { a: 1, b: "c" }, { b: "c", a: 1 }, true ],
		[ { a: 1 }, { a: 1, b: undefined }, false ],
		[ { a: 1, b: undefined }, { a: 1, c: undefined }, false ],
		[ { a: { b: { c: 1 } } }, { a: { b: { c: 1 } } }, true ],
		[ { a: { b: { c: 1 } } }, { a: { b: { c: 2 } } }, false ],
		[ [], [], true ],
		[ [ 1, [ 2, 3 ] ], [ 1, [ 2, 3 ] ], true ],
		[ [ 1, 2 ], [ 2, 1 ], false ],
		[ [ 1, 2 ], [ 1, 2, 3 ], false ],
		[ [ { a: 1 } ], [ { a: 1 } ], true ]
	])("equal(%j, %j) is %s", (a, b, expected) => {
		expect(equal(a, b)).toBe(expected);
		expect(equal(b, a)).toBe(expected);
	});

	it("uses the equals method of the first value if available", () => {
		const equals = vi.fn(() => true);
		const a = { equals };
		const b = { other: true };
		expect(equal(a, b)).toBe(true);
		expect(equals).toHaveBeenCalledWith(b);
	});

	it("respects an equals method returning false", () => {
		const a = { foo: 1, equals: () => false };
		expect(equal(a, a)).toBe(false);
	});
});
