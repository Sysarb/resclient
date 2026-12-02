import * as obj from './obj.js';
import type ResClient from './ResClient.js';
import type { EventCallback } from './EventBus.js';

/**
 * Add event data
 */
export interface ResCollectionAddEvent<T = any> {
	/** Item being added to the collection. */
	item: T;
	/** Index where item was added. */
	idx: number;
}

/**
 * Remove event data
 */
export interface ResCollectionRemoveEvent<T = any> {
	/** Item being removed from the collection. */
	item: T;
	/** Index from where the item was removed. */
	idx: number;
}

/**
 * Add event emitted on any item being added to the collection.
 */
export type ResCollectionAddCallback<T = any, C = ResCollection<T>> = EventCallback<ResCollectionAddEvent<T>, C>;

/**
 * Remove event emitted on any item being removed from the collection.
 */
export type ResCollectionRemoveCallback<T = any, C = ResCollection<T>> = EventCallback<ResCollectionRemoveEvent<T>, C>;

/**
 * ResCollection options.
 */
export interface ResCollectionOptions<T = any> {
	/** Id callback function. Used to get items by id. */
	idCallback?: ((item: T) => string | number) | null;
}

/**
 * ResCollection represents a collection provided over the RES API.
 */
class ResCollection<T = any> implements Iterable<T> {

	/** @internal */
	_api: ResClient;
	/** @internal */
	_rid: string;
	/** @internal */
	_idCallback: ((item: T) => string | number) | null;
	/** @internal */
	_map: Record<string, T> | null;
	/** @internal */
	_list: T[];

	/**
	 * Creates an ResCollection instance
	 * @param api ResClient instance
	 * @param rid Resource id.
	 * @param opt Optional settings
	 */
	constructor(api: ResClient, rid: string, opt?: ResCollectionOptions<T>) {
		const o = obj.copy(opt, {
			idCallback: { type: '?function' }
		});

		this._api = api;
		this._rid = rid;
		this._idCallback = o.idCallback;

		this._map = this._idCallback ? {} : null;
		this._list = [];
	}

	/**
	 * ResClient instance.
	 * @returns ResClient instance
	 */
	getClient(): ResClient {
		return this._api;
	}

	/**
	 * Collection resource ID
	 * @returns Resource ID
	 */
	getResourceId(): string {
		return this._rid;
	}

	/**
	 * Length of the collection
	 */
	get length(): number {
		return this._list.length;
	}

	/**
	 * Internal collection array. Do not mutate directly.
	 */
	get list(): T[] {
		return this._list;
	}

	/**
	 * Attach a collection event handler function for one or more events.
	 * If no event or handler is provided, the collection will still be considered listened to,
	 * until a matching off call without arguments is made.
	 * Available events are 'add', 'remove', and custom events.
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function to execute when the event is emitted.
	 */
	on(events: 'add', handler: ResCollectionAddCallback<T, this>): this;
	on(events: 'remove', handler: ResCollectionRemoveCallback<T, this>): this;
	on(events?: string | null, handler?: EventCallback | null): this;
	on(events?: string | null, handler?: EventCallback | null): this {
		this._api.resourceOn(this._rid, events, handler);
		return this;
	}

	/**
	 * Remove a collection event handler function.
	 * Available events are 'add', 'remove', and custom events.
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function to remove.
	 */
	off(events: 'add', handler: ResCollectionAddCallback<T, this>): this;
	off(events: 'remove', handler: ResCollectionRemoveCallback<T, this>): this;
	off(events?: string | null, handler?: EventCallback | null): this;
	off(events?: string | null, handler?: EventCallback | null): this {
		this._api.resourceOff(this._rid, events, handler);
		return this;
	}

	/**
	 * Get an item from the collection by id.
	 * Requires that id callback is defined for the collection.
	 * @param id Id of the item
	 * @returns Item with the id. Undefined if key doesn't exist
	 */
	get(id: string | number): T | undefined {
		this._hasId();
		return this._map![id];
	}

	/**
	 * Retrieves the order index of an item.
	 * @param item Item to find
	 * @returns Order index of the first matching item. -1 if the item doesn't exist.
	 */
	indexOf(item: T): number {
		return this._list.indexOf(item);
	}

	/**
	 * Gets an item from the collection by index position
	 * @param idx Index of the item
	 * @returns Item at the given index. Undefined if the index is out of bounds.
	 */
	atIndex(idx: number): T | undefined {
		return this._list[idx];
	}

	/**
	 * Calls a method on the collection.
	 * @param method Method name
	 * @param params Method parameters
	 * @returns Promise of the call result.
	 */
	call<R = unknown>(method: string, params?: unknown): Promise<R> {
		return this._api.call<R>(this._rid, method, params);
	}

	/**
	 * Calls an auth method on the collection.
	 * @param method Auth method name
	 * @param params Method parameters
	 * @returns Promise of the auth result.
	 */
	auth<R = unknown>(method: string, params?: unknown): Promise<R> {
		return this._api.authenticate<R>(this._rid, method, params);
	}

	/**
	 * Returns a shallow clone of the internal array.
	 * @returns Clone of internal array
	 */
	toArray(): T[] {
		return this._list.slice();
	}

	/**
	 * Initializes the collection with a data array.
	 * Should only be called by the ResClient instance.
	 * @param data ResCollection data array
	 * @internal
	 */
	__init(data: T[] | null | undefined): void {
		this._list = data || [];

		if (this._idCallback) {
			const cb = this._idCallback;
			const map: Record<string, T> = {};
			this._map = map;
			this._list.forEach(v => {
				const id = String(cb(v));
				if (map[id]) {
					throw new Error("Duplicate id - " + id);
				}
				map[id] = v;
			});
		}
	}

	/**
	 * Add an item to the collection.
	 * Should only be called by the ResClient instance.
	 * @param item Item
	 * @param idx Index value of where to insert the item.
	 * @internal
	 */
	__add(item: T, idx: number): void {
		this._list.splice(idx, 0, item);

		if (this._idCallback) {
			const id = String(this._idCallback(item));
			if (this._map![id]) {
				throw new Error("Duplicate id - " + id);
			}
			this._map![id] = item;
		}
	}

	/**
	 * Remove an item from the collection.
	 * Should only be called by the ResClient instance.
	 * @param idx Index of the item to remove
	 * @returns Removed item or undefined if no item was removed
	 * @internal
	 */
	__remove(idx: number): T | undefined {
		const item = this._list[idx];
		this._list.splice(idx, 1);

		if (this._idCallback) {
			delete this._map![this._idCallback(item)];
		}

		return item;
	}

	/** @internal */
	_hasId(): void {
		if (!this._idCallback) {
			throw new Error("No id callback defined");
		}
	}

	toJSON(): unknown[] {
		return this._list.map((v: unknown) => {
			const o = v as { toJSON?: () => unknown } | null;
			return o !== null && typeof o === 'object' && o.toJSON
				? o.toJSON()
				: v;
		});
	}

	[Symbol.iterator](): Iterator<T> {
		let i = 0;
		const a = this._list || [],
			l = a.length;

		return {
			next: function() {
				return { value: a[i++], done: i > l } as IteratorResult<T>;
			}
		};
	}
}

export default ResCollection;
