import { fetch, Response } from "undici";
import { GristClient } from "./grist.client";
import {
  BadGatewayException,
  ServiceUnavailableException,
} from "@nestjs/common";

jest.mock("undici", () => ({
  ...jest.requireActual("undici"),
  fetch: jest.fn(),
}));

const document = {
  url: "https://grist.example.test",
  apiKey: "fixture",
  docId: "a/b",
};
const client = new GristClient({ timeoutMs: 500 });
const send = jest.mocked(fetch);
beforeEach(() => send.mockReset());

it("adresse le bon document et transmet les données JSON", async () => {
  send.mockResolvedValue(Response.json({ id: 7 }));
  await expect(
    client.request(document, "/tables", {
      method: "POST",
      body: { label: "A" },
    }),
  ).resolves.toEqual({ id: 7 });
  expect(send).toHaveBeenCalledWith(
    "https://grist.example.test/api/docs/a%2Fb/tables",
    expect.objectContaining({
      method: "POST",
      headers: {
        Authorization: "Bearer fixture",
        "Content-Type": "application/json",
      },
      body: '{"label":"A"}',
    }),
  );
});
it("traduit un refus HTTP même si la réponse est illisible", async () => {
  send.mockResolvedValue(new Response("indisponible", { status: 503 }));
  await expect(client.request(document, "/tables")).rejects.toThrow(
    BadGatewayException,
  );
});
it("traduit une interruption réseau", async () => {
  send.mockRejectedValue(new Error("connexion interrompue"));
  await expect(client.request(document, "/tables")).rejects.toThrow(
    ServiceUnavailableException,
  );
});
