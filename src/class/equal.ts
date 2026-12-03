// Deep equal comparison
function eq(a: unknown, b: unknown): boolean {
	if (a === b) return true;

	if (a && b && typeof a == 'object' && typeof b == 'object') {
		let length: number, i: number;
		if (Array.isArray(a)) {
			const ba = b as unknown[];
			length = a.length;
			if (length != ba.length) return false;
			for (i = length; i-- !== 0;) {
				if (!eq(a[i], ba[i])) return false;
			}
			return true;
		}

		const ao = a as Record<string, unknown>;
		const bo = b as Record<string, unknown>;
		const keys = Object.keys(ao);
		length = keys.length;
		if (length !== Object.keys(bo).length) return false;

		for (i = length; i-- !== 0;)
			if (!Object.prototype.hasOwnProperty.call(bo, keys[i])) return false;

		for (i = length; i-- !== 0;) {
			const key = keys[i];
			if (!eq(ao[key], bo[key])) return false;
		}

		return true;
	}

	return false;
}

interface Equatable {
	equals(o: unknown): boolean;
}

function isEquatable(a: unknown): a is Equatable {
	return typeof a === 'object' && a !== null && typeof (a as Partial<Equatable>).equals === 'function';
}

/**
 * Compares two values deeply.
 * If a has an equals method, that method is used for comparison.
 * @param a Value to compare with b.
 * @param b Value to compare with a.
 * @returns True if the values are equal, otherwise false.
 */
export default function equal(a: unknown, b: unknown): boolean {
	return isEquatable(a)
		? a.equals(b)
		: eq(a, b);
}
