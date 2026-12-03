import type { Resource, ResourceType } from './ResClient.js';

type Timeout = ReturnType<typeof setTimeout>;

/**
 * Unsubscribe callback.
 * If useDelay is true, the callback should schedule the unsubscribe and return the timeout.
 */
export type UnsubscribeCallback = (ci: CacheItem, useDelay?: boolean) => Timeout | undefined | void;

/**
 * CacheItem holds a cached resource and its reference counters.
 * @internal
 */
class CacheItem {

	rid: string;
	_unsubscribe: UnsubscribeCallback;

	type: ResourceType | null;
	item: Resource | null;
	/** Count of direct listeners. */
	direct: number;
	/** Count of indirect references from other cached resources. */
	indirect: number;
	/** Count of direct subscriptions towards Resgate. */
	subscribed: number;
	promise: Promise<Resource> | null;
	declare unsubTimeout?: Timeout | null;

	/**
	 * Creates a CacheItem instance
	 * @param rid Resource ID
	 * @param unsubscribe Unsubscribe callback
	 */
	constructor(rid: string, unsubscribe: UnsubscribeCallback) {
		this.rid = rid;
		this._unsubscribe = unsubscribe;

		this.type = null;
		this.item = null;
		this.direct = 0;
		this.indirect = 0;
		this.subscribed = 0;
		this.promise = null;
	}

	/**
	 * Adds or subtracts from the subscribed counter.
	 * @param dir Value to add. If 0, the subscribed counter will be set to 0.
	 */
	addSubscribed(dir: number): void {
		this.subscribed += dir ? dir : -this.subscribed;
		if (!this.subscribed && this.unsubTimeout) {
			clearTimeout(this.unsubTimeout);
			this.unsubTimeout = null;
		}
		// Going from no subscription to having a subscription, from getting the
		// resource as a resource response, we should check if we should start
		// an unsubscribe timer.
		if (this.item && dir > 0 && this.subscribed == dir) {
			this._checkUnsubscribe();
		}
	}

	setPromise(promise: Promise<Resource>): Promise<Resource> {
		if (!this.item) {
			this.promise = promise;
		}
		return promise;
	}

	setItem(item: Resource, type: ResourceType): this {
		this.item = item;
		this.type = type;
		this.promise = null;
		this._checkUnsubscribe();
		return this;
	}

	setType(modelType: ResourceType): this {
		this.type = modelType;
		return this;
	}

	addDirect(): void {
		if (this.unsubTimeout) {
			clearTimeout(this.unsubTimeout);
			this.unsubTimeout = null;
		}
		this.direct++;
	}

	removeDirect(): void {
		this.direct--;
		if (this.direct < 0) {
			throw "Direct count reached below 0";
		}
		if (this.subscribed) {
			this._checkUnsubscribe();
		} else {
			// The subscription might be stale and should then be removed directly
			this._unsubscribe(this);
		}
	}

	resetTimeout(): void {
		if (this.unsubTimeout) {
			clearTimeout(this.unsubTimeout);
			this.unsubTimeout = null;
			this._checkUnsubscribe();
		}
	}

	_checkUnsubscribe(): void {
		if (!this.subscribed || this.direct || this.unsubTimeout) {
			return;
		}

		this.unsubTimeout = this._unsubscribe(this, true) || null;
	}

	addIndirect(n: number = 1): void {
		this.indirect += n;
		if (this.indirect < 0) {
			throw "Indirect count reached below 0";
		}
	}

}

export default CacheItem;
