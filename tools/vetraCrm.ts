import { createTool } from "@runflow-ai/sdk";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const DEFAULT_BASE_URL = "https://hackathon.clients.runflow.ai";

function loadLocalEnv() {
  const envPath = resolve(process.cwd(), ".env");

  if (!existsSync(envPath)) {
    return;
  }

  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separator = trimmed.indexOf("=");
    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    const value = rawValue.replace(/^['"]|['"]$/g, "");

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function getCrmConfig() {
  loadLocalEnv();

  const baseUrl = process.env.VETRA_API_BASE_URL || DEFAULT_BASE_URL;
  const apiKey = process.env.VETRA_API_KEY || process.env.VETRA_CRM_API_KEY;

  if (!apiKey) {
    throw new Error(
      "Missing VETRA_API_KEY. Configure the Vetra CRM API key before using CRM tools.",
    );
  }

  return {
    baseUrl: baseUrl.replace(/\/$/, ""),
    apiKey,
  };
}

export async function crmRequest<T>(path: string): Promise<T> {
  const { baseUrl, apiKey } = getCrmConfig();
  const response = await fetch(`${baseUrl}${path}`, {
    headers: {
      accept: "application/json",
      "x-api-key": apiKey,
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`CRM request failed: ${response.status} ${body}`);
  }

  return response.json() as Promise<T>;
}

export async function fetchVetraLead(externalId: string) {
  return crmRequest(`/api/leads/${encodeURIComponent(externalId)}`);
}

export async function updateVetraLead(externalId: string, patch: Record<string, unknown>) {
  const { baseUrl, apiKey } = getCrmConfig();
  const response = await fetch(`${baseUrl}/api/leads/${encodeURIComponent(externalId)}`, {
    method: "PATCH",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify(patch),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`CRM update failed: ${response.status} ${body}`);
  }

  return response.json() as Promise<Record<string, unknown>>;
}

export const listLeads = createTool({
  id: "list_vetra_leads",
  description:
    "List Vetra CRM leads without full documents. Use this to verify CRM access and discover external_id values.",
  inputSchema: z.object({
    limit: z.coerce.number().int().min(1).max(200).default(10),
    temperature: z.enum(["hot", "warm", "cold", "unclassified"]).optional(),
  }),
  execute: async ({ context }) => {
    const params = new URLSearchParams({
      limit: String(context.limit),
      sort: "priority",
    });

    if (context.temperature) {
      params.set("temperature", context.temperature);
    }

    return crmRequest(`/api/leads?${params.toString()}`);
  },
});

export const getLead = createTool({
  id: "get_vetra_lead",
  description:
    "Get one Vetra CRM lead by external_id, including documents and activities.",
  inputSchema: z.object({
    externalId: z.string().min(1).describe("Lead external_id, for example L-023 or V-003."),
  }),
  execute: async ({ context }) => {
    return fetchVetraLead(context.externalId);
  },
});
