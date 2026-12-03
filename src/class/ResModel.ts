import * as obj from './obj.js';
import type { Definition } from './obj.js';
import equal from './equal.js';
import type ResClient from './ResClient.js';
import type { EventCallback } from './EventBus.js';

/**
 * Change event emitted on any change to one or more public (non-underscore) properties.
 * @param changed Changed key/value object where key is the changed property, and value is the old property value.
 * @param model ResModel emitting the event.
 * @param event Event name including namespace.
 * @param action Event action.
 */
export type ResModelChangeCallback<M extends ResModel = ResModel> = EventCallback<Record<string, unknown>, M>;

/**
 * ResModel options.
 */
export interface ResModelOptions {
	/** Object definition. If not provided, any value will be allowed. */
	definition?: Definition | null;
}

/**
 * ResModel represents a model provided over the RES API.
 */
class ResModel {

	/** @internal */
	_rid: string;
	/** @internal */
	_api: ResClient;
	/** @internal */
	_props: Record<string, any>;
	/**
	 * Set through obj.update, which requires that the property is not
	 * already defined on the instance.
	 * @internal
	 */
	declare _definition: Definition | null;

	/**
	 * Creates a ResModel instance
	 * @param api ResClient instance
	 * @param rid Resource id.
	 * @param opt Optional parameters.
	 */
	constructor(api: ResClient, rid: string, opt?: ResModelOptions) {
		obj.update(this, opt, {
			definition: { type: '?object', property: '_definition' }
		});

		this._rid = rid;
		this._api = api;
		this._props = {};
	}

	/**
	 * Model properties.
	 * @returns Anonymous object with all model properties.
	 */
	get props(): Record<string, any> {
		return this._props;
	}

	/**
	 * ResClient instance.
	 * @returns ResClient instance
	 */
	getClient(): ResClient {
		return this._api;
	}

	/**
	 * Model resource ID
	 * @returns Resource ID
	 */
	getResourceId(): string {
		return this._rid;
	}

	/**
	 * Attach a model event handler function for one or more events.
	 * If no event or handler is provided, the model will still be considered listened to,
	 * until a matching off call without arguments is made.
	 * Available events are 'change', or custom events.
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function to execute when the event is emitted.
	 */
	on(events: 'change', handler: ResModelChangeCallback<this>): this;
	on(events?: string | null, handler?: EventCallback | null): this;
	on(events?: string | null, handler?: EventCallback | null): this {
		this._api.resourceOn(this._rid, events, handler);
		return this;
	}

	/**
	 * Remove a model event handler function.
	 * Available events are 'change', or custom events.
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function to remove.
	 */
	off(events: 'change', handler: ResModelChangeCallback<this>): this;
	off(events?: string | null, handler?: EventCallback | null): this;
	off(events?: string | null, handler?: EventCallback | null): this {
		this._api.resourceOff(this._rid, events, handler);
		return this;
	}

	/**
	 * Calls the set method to update model properties.
	 * @param props Properties. Set value to undefined to delete a property.
	 * @returns Promise of the call being completed.
	 */
	set(props: Record<string, unknown>): Promise<unknown> {
		return this._api.setModel(this._rid, props);
	}

	/**
	 * Calls a method on the model.
	 * @param method Method name
	 * @param params Method parameters
	 * @returns Promise of the call result.
	 */
	call<T = unknown>(method: string, params?: unknown): Promise<T> {
		return this._api.call<T>(this._rid, method, params);
	}

	/**
	 * Calls an auth method on the model.
	 * @param method Auth method name
	 * @param params Method parameters
	 * @returns Promise of the auth result.
	 */
	auth<T = unknown>(method: string, params?: unknown): Promise<T> {
		return this._api.authenticate<T>(this._rid, method, params);
	}

	/**
	 * Initializes the model with a data object.
	 * Should only be called by the ResClient instance.
	 * @param data Data object
	 * @internal
	 */
	__init(data: Record<string, unknown>): void {
		this.__update(data);
	}

	/**
	 * Updates the model.
	 * Should only be called by the ResClient instance.
	 * @param props Properties to update
	 * @param reset Flag that sets if missing values should be deleted.
	 * @returns Changed properties
	 * @internal
	 */
	__update(props: Record<string, unknown> | null | undefined, reset?: boolean): Record<string, unknown> | null {
		if (!props) {
			return null;
		}

		let changed: Record<string, unknown> | null = null;
		let v: unknown, promote: boolean;
		const p = this._props;
		// Properties are promoted to the model instance itself.
		const self = this as unknown as Record<string, unknown>;

		if (reset) {
			props = Object.assign({}, props);
			for (const k in p) {
				if (!Object.prototype.hasOwnProperty.call(props, k)) {
					props[k] = undefined;
				}
			}
		}

		if (this._definition) {
			changed = obj.update(p, props, this._definition);
			for (const key in changed) {
				if ((Object.prototype.hasOwnProperty.call(this, key) || !self[key]) && key[0] !== '_') {
					v = p[key];
					if (v === undefined) {
						delete self[key];
					} else {
						self[key] = v;
					}
				}
			}
		} else {
			for (const key in props) {
				v = props[key];
				promote = (Object.prototype.hasOwnProperty.call(this, key) || !self[key]) && key[0] !== '_';
				if (!equal(p[key], v)) {
					changed = changed || {};
					changed[key] = p[key];
					if (v === undefined) {
						delete p[key];
						if (promote) delete self[key];
					} else {
						p[key] = v;
						if (promote) self[key] = v;
					}
				}
			}
		}

		return changed;
	}

	toJSON(): Record<string, unknown> {
		const o: Record<string, unknown> = this._definition
			? obj.copy(this._props, this._definition)
			: Object.assign({}, this._props);
		for (const k in o) {
			const v = o[k] as { toJSON?: () => unknown } | null;
			if (typeof v === 'object' && v !== null && v.toJSON) {
				o[k] = v.toJSON();
			}
		}
		return o;
	}
}

export default ResModel;
