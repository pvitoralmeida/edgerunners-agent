import { createTool } from "@runflow-ai/sdk";
import { z } from "zod";
import { fetchVetraLead } from "./vetraCrm";

type LeadDocument = {
  kind?: string;
  title?: string;
  body?: string;
  occurred_at?: string | null;
};

type Activity = {
  type?: string;
  title?: string;
  body?: string | null;
  created_at?: string;
};

type VetraLead = {
  external_id: string;
  stage?: string | null;
  name?: string;
  company?: string;
  role?: string | null;
  fair_notes?: string | null;
  documents?: LeadDocument[];
  activities?: Activity[];
};

type SourceKind = "customer" | "seller" | "fair";
type SignalField = "positive" | "risk" | "neutral";

type SourceText = {
  source: string;
  text: string;
  kind: SourceKind;
};

type EvidenceHit = {
  signal: string;
  evidence: string;
  evidence_source: string;
  source_kind: SourceKind;
  weight: number;
  field: SignalField;
};

type ExtractedField = {
  value: string;
  evidence_source: string;
  source_kind: SourceKind;
  confidence: "high" | "medium" | "low";
};

type SignalRule = {
  signal: string;
  weight: number;
  field: SignalField;
  sourceKinds?: SourceKind[];
  patterns: RegExp[];
};

const SIGNALS: SignalRule[] = [
  {
    signal: "decision_maker",
    weight: 18,
    field: "positive",
    sourceKinds: ["customer", "fair"],
    patterns: [/\b(cfo|ceo|cro|diretor|diretora|vp|socio|socia|fundador|fundadora|decisor)\b/i],
  },
  {
    signal: "clear_pain",
    weight: 14,
    field: "positive",
    patterns: [/\b(manual|retrabalho|erro|erros|gargalo|demora|fila|processo|automatiza|reducao de erros|reduzir erros|glosa|recall|ruptura|churn)\b/i],
  },
  {
    signal: "customer_urgency",
    weight: 16,
    field: "positive",
    sourceKinds: ["customer"],
    patterns: [/\b(urgente|essa semana|esta semana|30 dias|imediato|prazo|go-live|precisamos resolver|comite.*04\/08|orcamento fecha)\b/i],
  },
  {
    signal: "proposal_or_contract",
    weight: 16,
    field: "positive",
    sourceKinds: ["customer"],
    patterns: [/\b(proposta|contrato|formalizar|assinatura|envie|mandar|pode enviar|numero fechado|n[uÃƒÆ’Ã‚Âº]mero fechado)\b/i],
  },
  {
    signal: "seller_follow_up_needed",
    weight: -6,
    field: "risk",
    sourceKinds: ["seller"],
    patterns: [/\b(tentar segunda|melhor tentar|follow-up|ligacao sem resposta|deixei recado|tentativa de ligacao|sem resposta|reagendar)\b/i],
  },
  {
    signal: "price_objection",
    weight: -22,
    field: "risk",
    patterns: [/\b(sem budget|fora do budget|nao cabe|teto|envelope|37% acima|mais que o dobro|preco matou|preco aqui|perdido por preco|orcamento curto|fluxo de caixa|caro demais)\b/i],
  },
  {
    signal: "competitor",
    weight: -18,
    field: "risk",
    patterns: [/\b(perdemos para|perdido para|perdida para|perda inequivoca para|contratada|contratou|concorrente escolhido|reuniao com o concorrente|reuniao com concorrente|concorrente.*reuniao marcada|fornecedor atual|nexops|jurisflow|fluxone|processmax|salesforce|hubspot|pipedrive|rd station|zoho)\b/i],
  },
  {
    signal: "timing_risk",
    weight: -16,
    field: "risk",
    patterns: [/\b(ano que vem|2027|proximo trimestre|sem prioridade|pausar|timing|depois vemos|retomar em|nao enviar agora|lead permanece perdido)\b/i],
  },
  {
    signal: "customer_gone_quiet",
    weight: -16,
    field: "risk",
    sourceKinds: ["customer"],
    patterns: [/\b(sem retorno|sumiu|nao respondeu|ghost|silencio absoluto|ausencia total de retorno)\b/i],
  },
];

const EXTRACTORS = {
  budget: [/\b(R\$\s?\d[\d\.]*,?\d*\s?(mil|k)?|budget|orcamento|teto|envelope|reserva declarada|alcada)\b/i],
  purchase_timeline: [/\b(comite\s+(de\s+)?(investimentos\s+)?(foi\s+)?(antecipado\s+)?(para\s+)?\d{2}\/\d{2}|orcamento\s+fecha|go-live|30\s+dias|60\s+dias|90\s+dias|janeiro|fevereiro|marco|abril|2027|ano\s+que\s+vem|retomar\s+em|ate\s+\d{2}\/\d{2})\b/i],
  interest_product: [/\b(crm|automacao|automacao comercial|pipeline|whatsapp|integracao|relatorio|dashboard|workflow|erp|agente|studio|portal|rastreabilidade)\b/i],
  pain_points: [/\b(manual|retrabalho|erro|erros|gargalo|demora|fila|processo|controle|perda de lead|glosa|recall|ruptura|churn|sla|disponibilidade)\b/i],
  objections: [/\b(sem budget|fora do budget|nao cabe|teto|envelope|concorrente|sem prioridade|timing|desconto|contrato de tres anos|compliance|sem retorno|silencio absoluto)\b/i],
  decision_maker: [/\b(cfo|ceo|cro|diretor|diretora|vp|socio|socia|fundador|fundadora|decisor|comite|gerente)\b/i],
};

function normalize(text: string | null | undefined) {
  return (text || "").replace(/\s+/g, " ").trim();
}

function snippet(text: string, index: number) {
  const start = Math.max(0, index - 90);
  const end = Math.min(text.length, index + 170);
  const value = text.slice(start, end).trim();
  return `${start > 0 ? "..." : ""}${value}${end < text.length ? "..." : ""}`;
}

function sourceKindForDocument(doc: LeadDocument): SourceKind {
  if (doc.kind === "email" || doc.kind === "whatsapp" || doc.kind === "meeting") {
    return "customer";
  }
  return "fair";
}

function collectTexts(lead: VetraLead) {
  const items: SourceText[] = [];

  if (lead.fair_notes) {
    items.push({ source: "fair_notes", text: normalize(lead.fair_notes), kind: "fair" });
  }

  for (const [index, doc] of (lead.documents || []).entries()) {
    const title = doc.title || `document ${index + 1}`;
    const kind = doc.kind || "document";
    items.push({
      source: `${kind}: ${title}`,
      text: normalize(doc.body),
      kind: sourceKindForDocument(doc),
    });
  }

  for (const [index, activity] of (lead.activities || []).entries()) {
    const title = activity.title || `activity ${index + 1}`;
    const kind = activity.type || "activity";
    items.push({
      source: `${kind}: ${title}`,
      text: normalize(activity.body || activity.title),
      kind: "seller",
    });
  }

  return items.filter((item) => item.text.length > 0);
}

function isFalsePricePositive(text: string) {
  return /nao vou te empurrar|n[aÃƒÆ’Ã‚Â£]o vou te empurrar|seria caro demais pra pouca coisa|caro demais pra pouca coisa/i.test(text);
}

function findSignals(lead: VetraLead): EvidenceHit[] {
  const hits: EvidenceHit[] = [];
  const texts = collectTexts(lead);

  for (const rule of SIGNALS) {
    for (const item of texts) {
      if (rule.sourceKinds && !rule.sourceKinds.includes(item.kind)) {
        continue;
      }

      const match = rule.patterns.map((pattern) => pattern.exec(item.text)).find(Boolean);
      if (match?.index !== undefined) {
        const evidence = snippet(item.text, match.index);
        if (rule.signal === "price_objection" && isFalsePricePositive(evidence)) {
          continue;
        }

        hits.push({
          signal: rule.signal,
          evidence,
          evidence_source: item.source,
          source_kind: item.kind,
          weight: rule.weight,
          field: rule.field,
        });
        break;
      }
    }
  }

  return hits;
}

function confidenceForSource(kind: SourceKind) {
  if (kind === "customer") return "high";
  if (kind === "fair") return "medium";
  return "low";
}

function extractField(
  lead: VetraLead,
  field: keyof typeof EXTRACTORS,
  options: { sourceKinds?: SourceKind[] } = {},
): ExtractedField | null {
  const texts = collectTexts(lead);
  for (const item of texts) {
    if (options.sourceKinds && !options.sourceKinds.includes(item.kind)) {
      continue;
    }

    for (const pattern of EXTRACTORS[field]) {
      const match = pattern.exec(item.text);
      if (match?.index !== undefined) {
        const value = snippet(item.text, match.index);
        if (field === "purchase_timeline" && item.kind === "seller" && /tentar|reagendar|recado|ligacao sem resposta/i.test(value)) {
          continue;
        }
        if (field === "objections" && isFalsePricePositive(value)) {
          continue;
        }

        return {
          value,
          evidence_source: item.source,
          source_kind: item.kind,
          confidence: confidenceForSource(item.kind),
        };
      }
    }
  }
  return null;
}

function isLost(stage: string | null | undefined) {
  return (stage || "").toLowerCase().includes("perdido");
}

function estimateTemperature(stage: string | null | undefined, score: number) {
  if (isLost(stage)) return "cold";
  const normalizedStage = (stage || "").toLowerCase();
  if (normalizedStage.includes("ganho")) return "hot";
  if (score >= 72) return "hot";
  if (score >= 42) return "warm";
  return "cold";
}

function scoreLead(stage: string | null | undefined, hits: EvidenceHit[]) {
  if (isLost(stage)) {
    const riskPenalty = hits.filter((hit) => hit.field === "risk").length * 2;
    return Math.max(0, Math.min(15, 10 - riskPenalty));
  }

  const normalizedStage = (stage || "").toLowerCase();
  let score = 45;

  if (normalizedStage.includes("contatado")) score = 52;
  if (normalizedStage.includes("proposta")) score = 62;
  if (normalizedStage.includes("ganho")) score = 90;

  score += hits.reduce((sum, hit) => sum + hit.weight, 0);
  return Math.max(0, Math.min(100, score));
}

function detectLossReason(lead: VetraLead, hits: EvidenceHit[]) {
  if (!isLost(lead.stage)) return null;

  const texts = collectTexts(lead);

  const rules: Array<{ reason: string; pattern: RegExp }> = [
    { reason: "preco", pattern: /perdido por preco|perda por orcamento|perda por orçamento|preco matou|problema.*numero|problema.*número|fora do budget|nao cabe|teto|envelope|fluxo de caixa|37% acima|mais que o dobro|sem budget|custo recorrente|implantacao/i },
    { reason: "concorrente", pattern: /perdemos para|perdido para|perdida para|perda inequivoca para|contratada|contratou|concorrente escolhido|jurisflow|fluxone|processmax|fornecedor atual|nexops/i },
    { reason: "timing", pattern: /perdido por timing|ano que vem|2027|retomar em|nao enviar agora|ciclo abre|orcamento abrir|orçamento abrir|congelou investimento|go-live.*2027/i },
    { reason: "sumico", pattern: /ausencia total de retorno|sem retorno|silencio absoluto|nao respondeu|quatro tentativas|sumiu/i },
  ];

  for (const rule of rules) {
    for (const item of texts) {
      const match = rule.pattern.exec(item.text);
      if (match?.index !== undefined) {
        return {
          reason: rule.reason,
          evidence: snippet(item.text, match.index),
          evidence_source: item.source,
        };
      }
    }
  }

  const joined = texts.map((item) => item.text).join(" ");
  for (const rule of rules) {
    const match = rule.pattern.exec(joined);
    if (match?.index !== undefined) {
      return {
        reason: rule.reason,
        evidence: snippet(joined, match.index),
        evidence_source: "historico agregado",
      };
    }
  }

  const risk = hits.find((hit) => hit.field === "risk");
  return risk
    ? { reason: "unclear", evidence: risk.evidence, evidence_source: risk.evidence_source }
    : { reason: "unclear", evidence: "Motivo de perda nao determinado nas regras preliminares.", evidence_source: "n/a" };
}

function choosePrimaryEvidence(lead: VetraLead, hits: EvidenceHit[], lossReason: ReturnType<typeof detectLossReason>) {
  if (lossReason) {
    return {
      signal: `loss_reason_${lossReason.reason}`,
      evidence: lossReason.evidence,
      evidence_source: lossReason.evidence_source,
      source_kind: "customer" as SourceKind,
      weight: -30,
      field: "risk" as SignalField,
    };
  }

  const customerCritical = hits.find((hit) => hit.source_kind === "customer" && hit.field === "risk");
  const customerPositive = hits.find((hit) => hit.source_kind === "customer" && hit.field === "positive");
  const sellerPositive = hits.find((hit) => hit.source_kind === "seller" && hit.field === "positive");
  const anyRisk = hits.find((hit) => hit.field === "risk");
  return customerCritical || customerPositive || sellerPositive || anyRisk || hits[0] || null;
}

function recommendNextAction(lead: VetraLead, temperature: string, hits: EvidenceHit[], lossReason: ReturnType<typeof detectLossReason>) {
  if (lossReason) {
    if (lossReason.reason === "timing") {
      return "Registrar perda por timing e respeitar a janela de retomada indicada; nao fazer follow-up ativo agora.";
    }
    if (lossReason.reason === "sumico") {
      return "Registrar perda por sumico; deixar porta aberta com retomada futura leve, sem insistencia agora.";
    }
    if (lossReason.reason === "concorrente") {
      return "Registrar perda por concorrente e capturar aprendizado competitivo no resumo.";
    }
    if (lossReason.reason === "preco") {
      return "Registrar perda por preco e explicar se o preco foi causa direta ou proxy de escopo/caixa.";
    }
    return "Registrar perda com motivo incerto e nao criar follow-up ativo sem nova evidencia.";
  }

  const names = new Set(hits.map((hit) => hit.signal));

  if (names.has("price_objection")) {
    return "Preparar resposta de ROI e validar budget com o decisor antes de avancar proposta.";
  }
  if (names.has("competitor")) {
    return "Mapear criterio de comparacao contra concorrente e reforcar diferencial relevante.";
  }
  if (names.has("seller_follow_up_needed")) {
    return "Fazer nova tentativa objetiva na segunda de manha e pedir confirmacao de interesse em uma pergunta binaria.";
  }
  if (temperature === "hot") {
    return "Confirmar decisor, valor, prazo e proximo passo contratual em uma chamada curta.";
  }
  if (temperature === "warm") {
    return "Qualificar dor, autoridade, budget e timeline antes de priorizar proposta.";
  }
  return "Manter baixa prioridade ate surgir evidencia nova de dor, autoridade ou urgencia.";
}

function uncertaintyNotes(lead: VetraLead, hits: EvidenceHit[]) {
  const notes: string[] = [];
  const hasCustomerEvidence = hits.some((hit) => hit.source_kind === "customer");
  const hasPositiveCustomerEvidence = hits.some(
    (hit) => hit.source_kind === "customer" && hit.field === "positive",
  );

  if (!lead.documents?.length) {
    notes.push("Lead sem documentos de cliente; analise depende de notas internas.");
  }
  if (!hasCustomerEvidence && !isLost(lead.stage)) {
    notes.push("Nenhuma evidencia direta do cliente foi detectada nas regras preliminares.");
  }
  if (!hasPositiveCustomerEvidence && !isLost(lead.stage)) {
    notes.push("Nao ha sinal positivo forte vindo diretamente do cliente.");
  }

  return notes;
}

export async function analyzeVetraLead(externalId: string) {
  const lead = (await fetchVetraLead(externalId)) as VetraLead;
  const hits = findSignals(lead);
  const lossReason = detectLossReason(lead, hits);
  const score = scoreLead(lead.stage, hits);
  const temperature = estimateTemperature(lead.stage, score);
  const primaryEvidence = choosePrimaryEvidence(lead, hits, lossReason);

  return {
    external_id: lead.external_id,
    name: lead.name,
    company: lead.company,
    stage: lead.stage,
    role: lead.role,
    preliminary: true,
    suggested_temperature: temperature,
    suggested_score: score,
    loss_reason: lossReason,
    primary_evidence: primaryEvidence
      ? {
          evidence: primaryEvidence.evidence,
          evidence_source: primaryEvidence.evidence_source,
          signal: primaryEvidence.signal,
          source_kind: primaryEvidence.source_kind,
        }
      : null,
    extracted_fields: {
      decision_maker: extractField(lead, "decision_maker", { sourceKinds: ["customer", "fair"] }),
      budget: extractField(lead, "budget", { sourceKinds: ["customer", "seller"] }),
      purchase_timeline: extractField(lead, "purchase_timeline", { sourceKinds: ["customer", "fair"] }),
      pain_points: extractField(lead, "pain_points"),
      objections: extractField(lead, "objections"),
      interest_product: extractField(lead, "interest_product", { sourceKinds: ["customer", "fair"] }),
    },
    suggested_next_action: recommendNextAction(lead, temperature, hits, lossReason),
    detected_signals: hits,
    uncertainty: uncertaintyNotes(lead, hits),
    source_counts: {
      documents: lead.documents?.length || 0,
      activities: lead.activities?.length || 0,
    },
  };
}

export function formatLeadAnalysis(result: Awaited<ReturnType<typeof analyzeVetraLead>>) {
  const positiveSignals = result.detected_signals.filter((signal) => signal.field === "positive");
  const risks = result.detected_signals.filter((signal) => signal.field === "risk");
  const evidence = result.primary_evidence;

  const fieldLine = (label: string, value: ExtractedField | null) => {
    if (!value) return `- ${label}: nao determinado`;
    return `- ${label}: ${value.value} (fonte: ${value.evidence_source}; tipo: ${value.source_kind}; confianca: ${value.confidence})`;
  };

  return [
    `Analise preliminar de ${result.external_id} - ${result.name} (${result.company})`,
    "",
    `- Temperatura sugerida: ${result.suggested_temperature}`,
    `- Score sugerido: ${result.suggested_score}`,
    `- Estagio atual: ${result.stage || "nao informado"}`,
    `- Cargo/funcao: ${result.role || "nao informado"}`,
    result.loss_reason ? `- Motivo de perda: ${result.loss_reason.reason}` : "- Motivo de perda: nao aplicavel",
    "",
    "Evidencia principal:",
    evidence
      ? `- ${evidence.evidence} (fonte: ${evidence.evidence_source}; tipo: ${evidence.source_kind}; sinal: ${evidence.signal})`
      : "- nao determinada",
    "",
    "Sinais positivos:",
    ...(positiveSignals.length
      ? positiveSignals.map((signal) => `- ${signal.signal}: ${signal.evidence} (fonte: ${signal.evidence_source}; tipo: ${signal.source_kind})`)
      : ["- nenhum sinal positivo forte detectado"]),
    "",
    "Riscos/objecoes:",
    ...(risks.length
      ? risks.map((signal) => `- ${signal.signal}: ${signal.evidence} (fonte: ${signal.evidence_source}; tipo: ${signal.source_kind})`)
      : ["- nenhum risco/objecao detectado nas regras preliminares"]),
    "",
    "Campos extraidos:",
    fieldLine("decision_maker", result.extracted_fields.decision_maker),
    fieldLine("budget", result.extracted_fields.budget),
    fieldLine("purchase_timeline", result.extracted_fields.purchase_timeline),
    fieldLine("pain_points", result.extracted_fields.pain_points),
    fieldLine("objections", result.extracted_fields.objections),
    fieldLine("interest_product", result.extracted_fields.interest_product),
    "",
    `Proxima acao sugerida: ${result.suggested_next_action}`,
    "",
    "Incertezas:",
    ...(result.uncertainty.length ? result.uncertainty.map((item) => `- ${item}`) : ["- nenhuma incerteza relevante detectada"]),
    "",
    "Nada foi gravado no CRM.",
  ].join("\n");
}

export const analyzeLead = createTool({
  id: "analyze_vetra_lead",
  description:
    "Fetch one Vetra CRM lead and return a preliminary structured audit analysis without writing anything to the CRM.",
  inputSchema: z.object({
    externalId: z.string().min(1).describe("Lead external_id, for example L-001."),
  }),
  execute: async ({ context }) => analyzeVetraLead(context.externalId),
});


