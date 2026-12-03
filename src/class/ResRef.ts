import type ResClient from './ResClient.js';
import type { Resource } from './ResClient.js';

/**
 * ResRef represents a soft resource reference value.
 */
class ResRef {

	/** @internal */
	_rid: string;
	/** @internal */
	_api: ResClient;

	/**
	 * Creates a ResRef instance
	 * @param api ResClient instance
	 * @param rid Resource id.
	 */
	constructor(api: ResClient, rid: string) {
		this._rid = rid;
		this._api = api;
	}

	/**
	 * Referenced resource ID.
	 */
	get rid(): string {
		return this._rid;
	}

	/**
	 * Get referenced resource.
	 * @returns Promise of the resource.
	 */
	get(): Promise<Resource> {
		return this._api.get(this._rid);
	}

	/**
	 * Tests if another ResRef object is equivalent to this instance.
	 * @param o Value to test equality against.
	 * @returns True if equal, otherwise false.
	 */
	equals(o: unknown): boolean {
		return o instanceof ResRef && o._api === this._api && o._rid === this._rid;
	}

	toJSON(): { rid: string } {
		return { "rid": this._rid };
	}
}

export default ResRef;
