interface TypeNode<F> {
	nodes?: Record<string, TypeNode<F>>;
	pwc?: TypeNode<F>;
	fwc?: TypeNode<F>;
	factory?: F;
}

/**
 * TypeList holds registered resource factory callbacks
 */
class TypeList<F> {

	/** @internal */
	root: TypeNode<F>;
	defaultFactory: F;

	/**
	 * Creates a TypeList instance
	 * @param defaultFactory Default factory function
	 */
	constructor(defaultFactory: F) {
		this.root = {};
		this.defaultFactory = defaultFactory;
	}

	/**
	 * Adds a resource factory callback to a pattern.
	 * The pattern may use the following wild cards:
	 * * The asterisk (*) matches any part at any level of the resource name.
	 * * The greater than symbol (>) matches one or more parts at the end of a resource name, and must be the last part.
	 * @param pattern Pattern of the resource type.
	 * @param factory Resource factory callback
	 */
	addFactory(pattern: string, factory: F): void {
		const tokens = pattern.split('.');
		let l = this.root;
		let n: TypeNode<F>;
		let sfwc = false;

		for (const t of tokens) {
			const lt = t.length;
			if (!lt || sfwc) {
				throw new Error("Invalid pattern");
			}

			if (lt > 1) {
				if (l.nodes) {
					n = l.nodes[t] = l.nodes[t] || {};
				} else {
					l.nodes = {};
					n = l.nodes[t] = {};
				}
			} else {
				if (t[0] === '*') {
					n = l.pwc = l.pwc || {};
				} else if (t[0] === '>') {
					n = l.fwc = l.fwc || {};
					sfwc = true;
				} else if (l.nodes) {
					n = l.nodes[t] = l.nodes[t] || {};
				} else {
					l.nodes = {};
					n = l.nodes[t] = {};
				}
			}
			l = n;
		}

		if (l.factory) {
			throw new Error("Pattern already registered");
		}

		l.factory = factory;
	}

	/**
	 * Removes a resource factory callback.
	 * @param pattern Pattern of the resource type.
	 * @returns Factory callback or undefined if no callback is registered on the pattern
	 */
	removeFactory(pattern: string): F | undefined {
		const tokens = pattern.split('.');
		let l = this.root;
		let n: TypeNode<F> | undefined;
		let sfwc = false;
		let lt: number;

		for (const t of tokens) {
			n = undefined;
			lt = t.length;
			if (lt && !sfwc) {
				if (lt > 1) {
					if (l.nodes) {
						n = l.nodes[t];
					}
				} else {
					if (t[0] === '*') {
						n = l.pwc;
					} else if (t[0] === '>') {
						n = l.fwc;
						sfwc = true;
					} else if (l.nodes) {
						n = l.nodes[t];
					}
				}
			}

			if (!n) {
				return;
			}
			l = n;
		}

		const f = l.factory;
		delete l.factory;
		return f;
	}

	/**
	 * Gets the factory callback that best matches the pattern.
	 * Matching will give priority to text, then to *-wildcards, and last to >-wildcards.
	 * @param rid Resource ID
	 * @returns Factory callback
	 */
	getFactory(rid: string): F {
		const tokens = rid.replace(/\?.*$/, '').split('.');
		return this._match(tokens, 0, this.root) || this.defaultFactory;
	}

	/** @internal */
	_match(ts: string[], i: number, l: TypeNode<F>): F | undefined {
		const t = ts[i++];
		let c = 2;
		let n = l.nodes ? l.nodes[t] : undefined;
		while (c--) {
			if (n) {
				if (ts.length === i) {
					if (n.factory) {
						return n.factory;
					}
				} else {
					const f = this._match(ts, i, n);
					if (f) {
						return f;
					}
				}
			}
			n = l.pwc;
		}
		n = l.fwc;
		return n && n.factory;
	}
}

export default TypeList;
