import { createTool } from "@runflow-ai/sdk";
import { z } from "zod";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeVetraLead } from "./analyzeLead";
import { fetchVetraLead, updateVetraLead } from "./vetraCrm";

type Analysis = Awaited<ReturnType<typeof analyzeVetraLead>>;

export function derivePriority(temperature: string): number {
  if (temperature === "hot") return 1;
  if (temperature === "warm") return 2;
  return 3;
}

function fieldText(value: { value?: string } | null) {
  return value?.value ? value.value : "Nao determinado.";
}

function dealValueText(result: Analysis) {
  const deal = result.deal_value;
  if (deal.amount === null) return "Nao determinado.";

  return `R$ ${deal.amount.toLocaleString("pt-BR")} (${deal.periodicity})`;
}

function buildSummary(result: Analysis) {
  const name = result.name || result.external_id;
  const company = result.company || "empresa nao informada";
  const confidence = Math.round(result.temperature_analysis.confidence * 100);

  const parts = [
    `Dossie de ${name} (${company}).`,
    `Temperatura sugerida: ${result.suggested_temperature} (score ${result.suggested_score}/100, confianca ${confidence}%, evidencia do cliente: ${result.temperature_analysis.customerEvidenceStrength}).`,
    `Valor estimado: ${dealValueText(result)}`,
  ];

  if (result.loss_reason) {
    parts.push(`Motivo de perda: ${result.loss_reason.reason}.`);
  }

  parts.push(`Proxima acao: ${result.suggested_next_action}.`);

  return parts.join(" ");
}

export function buildCrmPatch(result: Analysis) {
  return {
    temperature: result.suggested_temperature,
    priority: derivePriority(result.suggested_temperature),
    score: result.suggested_score,
    deal_value: result.deal_value.amount,
    decision_maker: fieldText(result.extracted_fields.decision_maker),
    budget: fieldText(result.extracted_fields.budget),
    purchase_timeline: fieldText(result.extracted_fields.purchase_timeline),
    pain_points: fieldText(result.extracted_fields.pain_points),
    objections: fieldText(result.extracted_fields.objections),
    interest_product: fieldText(result.extracted_fields.interest_product),
    loss_reason: result.loss_reason?.reason ?? "nao aplicavel",
    evidence: result.primary_evidence?.evidence ?? "nao determinada",
    evidence_source: result.primary_evidence?.evidence_source ?? "n/a",
    next_action: result.suggested_next_action,
    summary: buildSummary(result),
  };
}

function backupLead(lead: unknown, externalId: string) {
  const dir = resolve(process.cwd(), "backups");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = resolve(dir, `${externalId}-before-${stamp}.json`);
  writeFileSync(path, JSON.stringify(lead, null, 2), "utf8");
  return path;
}

export async function updateLeadInCrm(externalId: string) {
  const lead = await fetchVetraLead(externalId);
  const backupPath = backupLead(lead, externalId);
  const analysis = await analyzeVetraLead(externalId);
  const patch = buildCrmPatch(analysis);
  await updateVetraLead(externalId, patch);

  return {
    external_id: externalId,
    backup_path: backupPath,
    written_fields: patch,
  };
}

export const updateLead = createTool({
  id: "update_vetra_lead",
  description:
    "Backup a Vetra CRM lead to the local backups/ folder, run the preliminary analysis, and write every analysis field back into the CRM (temperature, priority, score, deal value, extracted fields, loss reason, evidence, next action, summary). Use only when the user explicitly asks to write or update the CRM.",
  inputSchema: z.object({
    externalId: z.string().min(1).describe("Lead external_id, for example L-001."),
  }),
  execute: async ({ context }) => updateLeadInCrm(context.externalId),
});
