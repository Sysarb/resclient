/**
 * Property type names supported by a property definition.
 */
export type PropertyType =
	| 'any'
	| 'string'
	| '?string'
	| 'number'
	| '?number'
	| 'boolean'
	| '?boolean'
	| 'object'
	| '?object'
	| 'function'
	| '?function';

/**
 * Property definition
 */
export interface PropertyDefinition {
	/** Type of the property. */
	type: PropertyType;
	/** Default value of the property. */
	default?: unknown;
	/** Asserts the value. Throws an exception on failed assertion. */
	assert?: (v: any) => void;
	/** Filter callback receiving the initial value as only parameter, returning the filtered value. */
	filter?: (v: any) => unknown;
	/** Name of target property. Default is to use the same property name as the source. */
	property?: string;
}

/**
 * Definition object which is a key/value object where the key is the
 * property and the value is the property type or a property definition.
 */
export type Definition = Record<string, PropertyType | PropertyDefinition>;

type AnyObject = Record<string, any>;

interface TypeHandler {
	default: () => unknown;
	assert: (v: unknown) => void;
	fromString: (v: string) => unknown;
}

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Compares two values deeply using strict equal testing for non-objects (===).<br>
 * Two objects are considered equal if they contain the same set of properties with equal value.
 * @param a Value to compare with b.
 * @param b Value to compare with a.
 * @returns True if the values are equal, otherwise false.
 */
const equal = function (a: unknown, b: unknown): boolean {
	// Check if a is a non-object
	if (a === null || typeof a !== 'object') {
		return a === b;
	}

	// Make sure b is also an object
	if (b === null || typeof b !== 'object') {
		return false;
	}

	const ao = a as AnyObject;
	const bo = b as AnyObject;
	const ak = Object.keys(ao).sort();
	const bk = Object.keys(bo).sort();

	if (ak.length != bk.length) return false;
	for (let i = 0, k: string;
		(k = ak[i]); i++) {
		if (k !== bk[i]) return false;

		if (!equal(ao[k], bo[k])) {
			return false;
		}
	}

	return true;
};

const parseBoolean = (v: string): boolean | undefined => {
	v = v.toLowerCase();
	if (v == 'true' || v == '1' || v == 'yes') {
		return true;
	}
	if (v == 'false' || v == '0' || v == 'no') {
		return false;
	}
	return undefined;
};

const TYPES: Record<PropertyType, TypeHandler> = {
	"any": {
		default: () => null,
		assert: () => {},
		fromString: v => v
	},
	"string": {
		default: () => "",
		assert: v => {
			if (typeof v !== "string") {
				throw new Error("Not a string");
			}
		},
		fromString: v => String(v),
	},
	"?string": {
		default: () => null,
		assert: v => {
			if (typeof v !== 'string' && v !== null) {
				throw new Error("Not a string or null");
			}
		},
		fromString: v => String(v) // Not possible to set null
	},
	"number": {
		default: () => 0,
		assert: v => {
			if (typeof v !== 'number') {
				throw new Error("Not a number");
			}
		},
		fromString: v => {
			const n = Number(v);
			if (isNaN(n)) {
				throw new Error("Not a number format");
			}
			return n;
		}
	},
	"?number": {
		default: () => null,
		assert: v => {
			if (typeof v !== 'number' && v !== null) {
				throw new Error("Not a number or null");
			}
		},
		fromString: v => {
			const n = !v || v.toLowerCase() == 'null' ? null : Number(v);
			if (n !== null && isNaN(n)) {
				throw new Error("Not a number format");
			}
			return n;
		}
	},
	"boolean": {
		default: () => false,
		assert: v => {
			if (typeof v !== 'boolean') {
				throw new Error("Not a boolean");
			}
		},
		fromString: v => {
			const b = parseBoolean(v);
			if (b === undefined) {
				throw new Error("Not a boolean format");
			}
			return b;
		}
	},
	"?boolean": {
		default: () => null,
		assert: v => {
			if (typeof v !== 'boolean' && v !== null) {
				throw new Error("Not a boolean or null");
			}
		},
		fromString: v => {
			const b = parseBoolean(v);
			if (b !== undefined) {
				return b;
			}
			if (v.toLowerCase() == 'null') {
				return null;
			}
			throw new Error("Not a nullable boolean format");
		}
	},
	"object": {
		default: () => ({}),
		assert: v => {
			if (typeof v !== 'object' || v === null) {
				throw new Error("Not an object");
			}
		},
		fromString: v => {
			return JSON.parse(v);
		}
	},
	"?object": {
		default: () => null,
		assert: v => {
			if (typeof v !== 'object') {
				throw new Error("Not an object or null");
			}
		},
		fromString: v => {
			return JSON.parse(v);
		}
	},
	"function": {
		default: () => function () {},
		assert: v => {
			if (typeof v !== 'function') {
				throw new Error("Not a function");
			}
		},
		fromString: () => {
			return () => {}; // Evaluating functions from strings is not allowed
		}
	},
	"?function": {
		default: () => null,
		assert: v => {
			if (typeof v !== 'function' && v !== null) {
				throw new Error("Not a function or null");
			}
		},
		fromString: () => {
			return null; // Evaluating functions from strings is not allowed
		}
	}
};

/**
 * Updates an target object from a source object based upon a definition
 * @param target Target object
 * @param source Source object
 * @param def Definition object which is a key/value object where the key is the property and the value is the property type or a property definition.
 * @param strict Strict flag. If true, exceptions will be thrown on errors. If false, errors will be ignored. Default is true.
 * @returns Key/value object where the key is the updated properties and the value is the old values. Null if nothing was updated.
 */
const update = function (target: object, source: unknown, def: Definition, strict: boolean = true): Record<string, unknown> | null {
	const src: AnyObject = source && typeof source == 'object' ? source as AnyObject : {};
	if (!def || typeof def != 'object') {
		throw new Error("Invalid definition");
	}

	const tgt = target as AnyObject;
	let updated = false;
	const updateObj: Record<string, unknown> = {};

	for (const key in def) {
		const dv = def[key];
		const d: PropertyDefinition = typeof dv === 'string'
			? { type: dv }
			: dv;

		const t = TYPES[d.type];
		if (!t) {
			throw new Error("Invalid definition type: " + d.type);
		}

		const tkey = hasOwn(d, 'property') ? d.property as string : key;

		// Check if target has any value set. If not, use default.
		if (!hasOwn(tgt, tkey)) {
			updated = true;
			updateObj[tkey] = undefined;
			tgt[tkey] = hasOwn(d, 'default') ? d.default : t.default();
		}

		// Check if source has value for the property. If not, continue to next property.
		if (!hasOwn(src, key)) {
			continue;
		}

		let v: unknown = src[key];
		if (typeof v === 'undefined') {
			continue;
		}

		try {
			// Convert from string
			if (typeof v === "string") {
				v = t.fromString(v);
			}

			// Apply filter to value
			if (d.filter) {
				v = d.filter(v);
			}

			// Type assertion
			t.assert(v);

			// Definition assertion
			if (d.assert) {
				d.assert(v);
			}

			// Check if the property value differs and set it as updated
			if (tgt[tkey] !== v) {
				updated = true;
				updateObj[tkey] = tgt[tkey];
				tgt[tkey] = v;
			}
		} catch (ex) {
			if (strict) {
				throw ex;
			}
		}
	}

	if (!updated) return null;

	return updateObj;
};

/**
 * Copies a source object based upon a definition
 * @param source Source object
 * @param def Definition object which is a key/value object where the key is the property and the value is the value type.
 * @param strict Strict flag. If true, exceptions will be thrown on errors. If false, errors will be ignored. Default is false.
 * @returns Copy of the object
 */
const copy = function (source: unknown, def: Definition, strict: boolean = false): Record<string, any> {
	const copy: Record<string, any> = {};
	update(copy, source, def, strict);
	return copy;
};

export {
	equal,
	update,
	copy
};
