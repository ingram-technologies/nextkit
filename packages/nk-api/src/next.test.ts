import { describe, expect, it } from "vitest";
import { createApiApp } from "./app.js";
import { HttpError } from "./errors.js";
import { createNextHandlers } from "./next.js";

const app = createApiApp({ title: "Test", version: "1.0.0", basePath: "/api/v1" })
	.get("/thing", (c) => c.json({ ok: true }))
	.post("/thing", async (c) => c.json({ got: await c.req.json() }, 201))
	.delete("/thing", () => {
		throw new HttpError(409, "In use");
	});

const handlers = createNextHandlers(app);

describe("createNextHandlers", () => {
	it("forwards each verb to the app under its own base path", async () => {
		const get = await handlers.GET(new Request("https://acme.test/api/v1/thing"));
		expect(get.status).toBe(200);
		expect(await get.json()).toEqual({ ok: true });

		const post = await handlers.POST(
			new Request("https://acme.test/api/v1/thing", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ a: 1 }),
			}),
		);
		expect(post.status).toBe(201);
		expect(await post.json()).toEqual({ got: { a: 1 } });
	});

	it("keeps the app's error envelope and 404", async () => {
		const del = await handlers.DELETE(
			new Request("https://acme.test/api/v1/thing", { method: "DELETE" }),
		);
		expect(del.status).toBe(409);
		expect(await del.json()).toEqual({ error: "In use" });

		const missing = await handlers.GET(
			new Request("https://acme.test/api/v1/nope"),
		);
		expect(missing.status).toBe(404);
		expect(await missing.json()).toEqual({ error: "Not found" });
	});
});
