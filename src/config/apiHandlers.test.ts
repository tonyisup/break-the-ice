// @vitest-environment node
import { describe, expect, it } from "vitest";
import ogHandler from "../../api/og";
import ogQuestionHandler from "../../api/og_question";
import questionHandler from "../../api/question";
import type { VercelRequest, VercelResponse } from "../../api/_lib/vercel";

// The API handlers type their arguments with the local stand-ins in
// api/_lib/vercel.ts. These tests drive them through the same response
// surface (status, send, setHeader) that Vercel provides at runtime.
const fakeResponse = () => {
  const recorded = {
    statusCode: 0,
    headers: {} as Record<string, unknown>,
    body: undefined as unknown,
  };
  const response = {
    status(code: number) {
      recorded.statusCode = code;
      return response;
    },
    send(body: unknown) {
      recorded.body = body;
      return response;
    },
    setHeader(name: string, value: unknown) {
      recorded.headers[name.toLowerCase()] = value;
      return response;
    },
  };
  return { response: response as unknown as VercelResponse, recorded };
};

const fakeRequest = (url: string, query: Record<string, string> = {}) =>
  ({ url, headers: { host: "example.test" }, query }) as unknown as VercelRequest;

describe("API handlers", () => {
  it("og rejects a request with neither text nor id", async () => {
    const { response, recorded } = fakeResponse();
    await ogHandler(fakeRequest("/api/og"), response);
    expect(recorded.statusCode).toBe(400);
    expect(recorded.body).toBe("Missing text or id parameter");
  });

  it("og renders a PNG share image from text", async () => {
    const { response, recorded } = fakeResponse();
    const text = encodeURIComponent('Would you rather <b>"fly"</b> & swim?');
    await ogHandler(fakeRequest(`/api/og?text=${text}`), response);

    expect(recorded.statusCode).toBe(200);
    expect(recorded.headers["content-type"]).toBe("image/png");
    const body = Buffer.from(recorded.body as Uint8Array);
    expect(body.subarray(1, 4).toString("ascii")).toBe("PNG");
  }, 30_000);

  it("og_question rejects a request without an id", async () => {
    const { response, recorded } = fakeResponse();
    await ogQuestionHandler(fakeRequest("/api/og_question"), response);
    expect(recorded.statusCode).toBe(400);
    expect(recorded.body).toBe("Missing id parameter");
  });

  it("question rejects a request without an id", async () => {
    const { response, recorded } = fakeResponse();
    await questionHandler(fakeRequest("/question"), response);
    expect(recorded.statusCode).toBe(400);
    expect(recorded.body).toBe("Invalid question ID");
  });
});
