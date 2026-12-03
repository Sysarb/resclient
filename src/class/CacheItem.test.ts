import CacheItem from './CacheItem.js';
import type { UnsubscribeCallback } from './CacheItem.js';
import type { Mock } from 'vitest';
import ResModel from './ResModel.js';
import type ResClient from './ResClient.js';

describe("CacheItem", () => {

	const timeout = setTimeout(() => {}, 0);
	clearTimeout(timeout);

	let unsubscribe: Mock<UnsubscribeCallback>;
	let ci: CacheItem;

	beforeEach(() => {
		// Returns a timeout when asked to delay the unsubscribe.
		unsubscribe = vi.fn<UnsubscribeCallback>((item, useDelay) => useDelay ? timeout : undefined);
		ci = new CacheItem('service.model', unsubscribe);
	});

	const item = () => new ResModel(null as unknown as ResClient, 'service.model');

	it("starts without item or references", () => {
		expect(ci.rid).toBe('service.model');
		expect(ci.item).toBe(null);
		expect(ci.type).toBe(null);
		expect(ci.direct).toBe(0);
		expect(ci.indirect).toBe(0);
		expect(ci.subscribed).toBe(0);
		expect(ci.promise).toBe(null);
	});

	describe("setPromise", () => {

		it("stores the promise while there is no item", () => {
			const p = Promise.resolve(item());
			expect(ci.setPromise(p)).toBe(p);
			expect(ci.promise).toBe(p);
		});

		it("does not store the promise when there is an item", () => {
			ci.setItem(item(), 'model');
			const p = Promise.resolve(item());
			expect(ci.setPromise(p)).toBe(p);
			expect(ci.promise).toBe(null);
		});
	});

	describe("setItem", () => {

		it("sets item and type, and clears the promise", () => {
			const m = item();
			ci.setPromise(Promise.resolve(m));
			expect(ci.setItem(m, 'model')).toBe(ci);
			expect(ci.item).toBe(m);
			expect(ci.type).toBe('model');
			expect(ci.promise).toBe(null);
		});

		it("schedules an unsubscribe for a subscribed item without listeners", () => {
			ci.addSubscribed(1);
			ci.setItem(item(), 'model');
			expect(unsubscribe).toHaveBeenCalledWith(ci, true);
			expect(ci.unsubTimeout).toBe(timeout);
		});

		it("does not schedule an unsubscribe for an item with listeners", () => {
			ci.addSubscribed(1);
			ci.addDirect();
			ci.setItem(item(), 'model');
			expect(unsubscribe).not.toHaveBeenCalled();
		});
	});

	describe("addSubscribed", () => {

		it("adds to the subscribed count", () => {
			ci.addSubscribed(1);
			ci.addSubscribed(2);
			ci.addSubscribed(-1);
			expect(ci.subscribed).toBe(2);
		});

		it("resets the subscribed count with 0", () => {
			ci.addSubscribed(3);
			ci.addSubscribed(0);
			expect(ci.subscribed).toBe(0);
		});

		it("clears a scheduled unsubscribe when no longer subscribed", () => {
			const clear = vi.spyOn(globalThis, 'clearTimeout');
			ci.setItem(item(), 'model');
			ci.addSubscribed(1);
			expect(ci.unsubTimeout).toBe(timeout);
			ci.addSubscribed(0);
			expect(clear).toHaveBeenCalledWith(timeout);
			expect(ci.unsubTimeout).toBe(null);
			clear.mockRestore();
		});

		it("schedules an unsubscribe when becoming subscribed with an item", () => {
			ci.setItem(item(), 'model');
			expect(unsubscribe).not.toHaveBeenCalled();
			ci.addSubscribed(1);
			expect(unsubscribe).toHaveBeenCalledWith(ci, true);
		});
	});

	describe("direct references", () => {

		it("counts direct references", () => {
			ci.addDirect();
			ci.addDirect();
			ci.removeDirect();
			expect(ci.direct).toBe(1);
		});

		it("throws when removing more direct references than added", () => {
			expect(() => ci.removeDirect()).toThrow("Direct count reached below 0");
		});

		it("cancels a scheduled unsubscribe on addDirect", () => {
			const clear = vi.spyOn(globalThis, 'clearTimeout');
			ci.setItem(item(), 'model');
			ci.addSubscribed(1);
			ci.addDirect();
			expect(clear).toHaveBeenCalledWith(timeout);
			expect(ci.unsubTimeout).toBe(null);
			clear.mockRestore();
		});

		it("schedules an unsubscribe when the last listener is removed from a subscribed item", () => {
			ci.setItem(item(), 'model');
			ci.addDirect();
			ci.addSubscribed(1);
			expect(unsubscribe).not.toHaveBeenCalled();
			ci.removeDirect();
			expect(unsubscribe).toHaveBeenCalledWith(ci, true);
		});

		it("unsubscribes directly when the last listener is removed from an unsubscribed item", () => {
			ci.setItem(item(), 'model');
			ci.addDirect();
			ci.removeDirect();
			expect(unsubscribe).toHaveBeenCalledTimes(1);
			expect(unsubscribe).toHaveBeenCalledWith(ci);
		});
	});

	describe("indirect references", () => {

		it("counts indirect references", () => {
			ci.addIndirect();
			ci.addIndirect(3);
			ci.addIndirect(-2);
			expect(ci.indirect).toBe(2);
		});

		it("throws when the indirect count goes below 0", () => {
			expect(() => ci.addIndirect(-1)).toThrow("Indirect count reached below 0");
		});
	});

	describe("resetTimeout", () => {

		it("restarts a scheduled unsubscribe", () => {
			ci.setItem(item(), 'model');
			ci.addSubscribed(1);
			expect(unsubscribe).toHaveBeenCalledTimes(1);
			ci.resetTimeout();
			expect(unsubscribe).toHaveBeenCalledTimes(2);
			expect(ci.unsubTimeout).toBe(timeout);
		});

		it("does nothing without a scheduled unsubscribe", () => {
			ci.resetTimeout();
			expect(unsubscribe).not.toHaveBeenCalled();
		});
	});
});
