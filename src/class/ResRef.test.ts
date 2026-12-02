import ResRef from './ResRef.js';
import type ResClient from './ResClient.js';

describe("ResRef", () => {

	const createApi = () => ({ get: vi.fn(() => Promise.resolve('resource')) }) as unknown as ResClient;

	it("holds the referenced resource ID", () => {
		const ref = new ResRef(createApi(), 'service.model');
		expect(ref.rid).toBe('service.model');
	});

	it("gets the referenced resource from the client", async () => {
		const api = createApi();
		const ref = new ResRef(api, 'service.model');
		await expect(ref.get()).resolves.toBe('resource');
		expect(api.get).toHaveBeenCalledWith('service.model');
	});

	it("equals a reference to the same resource on the same client", () => {
		const api = createApi();
		const ref = new ResRef(api, 'service.model');
		expect(ref.equals(new ResRef(api, 'service.model'))).toBe(true);
		expect(ref.equals(new ResRef(api, 'service.other'))).toBe(false);
		expect(ref.equals(new ResRef(createApi(), 'service.model'))).toBe(false);
		expect(ref.equals({ rid: 'service.model' })).toBe(false);
		expect(ref.equals(null)).toBe(false);
	});

	it("serializes to a reference object", () => {
		const ref = new ResRef(createApi(), 'service.model');
		expect(ref.toJSON()).toEqual({ rid: 'service.model' });
		expect(JSON.stringify({ ref })).toBe('{"ref":{"rid":"service.model"}}');
	});
});
