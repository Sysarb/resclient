import ResError from './ResError.js';
import { isResError } from './ResClient.js';

describe("ResError", () => {

	it("holds the resource ID", () => {
		const err = new ResError('service.model');
		expect(err.rid).toBe('service.model');
		expect(err.getResourceId()).toBe('service.model');
	});

	it("only sets method and params when a method is given", () => {
		const err = new ResError('service.model');
		expect('method' in err).toBe(false);
		expect('params' in err).toBe(false);

		const callErr = new ResError('service.model', 'call.service.model.test', { foo: "bar" });
		expect(callErr.method).toBe('call.service.model.test');
		expect(callErr.params).toEqual({ foo: "bar" });
	});

	it("initializes code, message and data from an error object", () => {
		const err = new ResError('service.model').__init({
			code: 'system.notFound',
			message: "Not found",
			data: { reason: 42 }
		});
		expect(err.code).toBe('system.notFound');
		expect(err.message).toBe("Not found");
		expect(err.data).toEqual({ reason: 42 });
	});

	it("defaults to an unknown error", () => {
		const err = new ResError('service.model').__init({});
		expect(err.code).toBe('system.unknownError');
		expect(err.message).toBe("Unknown error");
		expect(err.data).toBe(undefined);
	});

	it("handles a missing error object", () => {
		const err = new ResError('service.model').__init(undefined);
		expect(err.code).toBe('system.unknownError');
	});

	describe("isResError", () => {

		it("returns true for ResError instances", () => {
			expect(isResError(new ResError('service.model'))).toBe(true);
		});

		it.each([
			null,
			undefined,
			new Error("error"),
			{ code: 'system.notFound', message: "Not found", rid: 'service.model' }
		])("returns false for %j", value => {
			expect(isResError(value)).toBe(false);
		});
	});
});
