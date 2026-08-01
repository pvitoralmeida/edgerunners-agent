export type Temperature = "hot" | "warm" | "cold";
export type SourceKind = "customer" | "seller" | "fair";
export type SignalField = "positive" | "risk" | "neutral";

export type TemperatureLead = {
  stage?: string | null;
  documents?: unknown[];
  activities?: unknown[];
  fair_notes?: string | null;
};

export type TemperatureEvidenceHit = {
  signal: string;
  evidence: string;
  evidence_source: string;
  source_kind: SourceKind;
  weight: number;
  field: SignalField;
};

export type CustomerEvidenceStrength = "strong" | "moderate" | "weak" | "none";

export type TemperatureAnalysis = {
  temperature: Temperature;
  score: number;
  confidence: number;
  customerEvidenceStrength: CustomerEvidenceStrength;
  positiveSignals: string[];
  blockingSignals: string[];
  rationale: string;
  scoreFactors: string[];
};

const STRONG_BUYING_SIGNALS = new Set([
  "customer_urgency",
  "proposal_or_contract",
  "committee_confirmed",
  "pilot_or_kickoff",
  "budget_confirmed",
]);

const QUALIFICATION_SIGNALS = new Set([
  "decision_maker",
  "budget_confirmed",
  "committee_confirmed",
  "committee_mention",
]);

const PAIN_SIGNALS = new Set(["clear_pain"]);

const SELLER_ACTION_SIGNALS = new Set(["seller_follow_up_needed"]);

const PENDING_MARKERS =
  /falta|aguardando|ainda nao|pendente|sem aprovacao|nao aprovado|precisa ser aprovado|vai passar|tem que passar|tem de passar|passa pelo socio|decisao com socio|socio decide|socio precisa|preciso ver com|preciso conversar com|preciso confirmar|preciso da aprovacao|preciso de aprovacao|aguardando o juridico|aguardando a diretoria|aguardando retorno do|sem retorno do|depende do|depende da|depende de aprovacao|so apos|somente apos|so depois|somente depois|vamos ver|depois vemos/i;

function normalizeText(value: string | null | undefined) {
  return (value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function isLostStage(stage: string | null | undefined) {
  const text = normalizeText(stage).replace(/nao perdido/g, "");
  return /\bperdido\b/.test(text);
}

function isWonStage(stage: string | null | undefined) {
  return /\bganho\b/.test(normalizeText(stage));
}

function stageSuggestsProgress(stage: string | null | undefined) {
  return /\b(proposta|negociacao|piloto|comite|validacao|demo)\b/i.test(
    normalizeText(stage),
  );
}

function hasHardCompetitorEvidence(hit: TemperatureEvidenceHit) {
  const text = normalizeText(hit.evidence);
  return /perdemos para|perda inequivoca para|perda .*para|contratada|contratou|concorrente escolhido/.test(text);
}

function hasHardTimingEvidence(hit: TemperatureEvidenceHit) {
  const text = normalizeText(hit.evidence);
  return /2027|ano que vem|retomar em|nao enviar agora|lead permanece perdido|pausar|sem prioridade|depois vemos/.test(text);
}

function hasHardPriceEvidence(hit: TemperatureEvidenceHit) {
  const text = normalizeText(hit.evidence);
  return /perdido por preco|preco matou|perda por orcamento|fora do budget|sem budget|nao cabe|mais que o dobro|37% acima/.test(text);
}

function isDirectCustomerPositive(hit: TemperatureEvidenceHit) {
  return hit.source_kind === "customer" && hit.field === "positive";
}

function isStrongBuyingHit(hit: TemperatureEvidenceHit) {
  if (!isDirectCustomerPositive(hit)) return false;
  if (!STRONG_BUYING_SIGNALS.has(hit.signal)) return false;

  return !PENDING_MARKERS.test(normalizeText(hit.evidence));
}

function uniqueSignals(hits: TemperatureEvidenceHit[]) {
  return Array.from(new Set(hits.map((hit) => hit.signal)));
}

function detectCustomerEvidenceStrength(hits: TemperatureEvidenceHit[]): CustomerEvidenceStrength {
  const customerHits = hits.filter((hit) => hit.source_kind === "customer");

  if (customerHits.some(isStrongBuyingHit)) {
    return "strong";
  }

  if (customerHits.some((hit) => hit.field === "positive")) {
    return "moderate";
  }

  if (customerHits.length > 0) {
    return "weak";
  }

  return "none";
}

function findDominantBlockers(lead: TemperatureLead, hits: TemperatureEvidenceHit[]) {
  if (isLostStage(lead.stage)) {
    return hits.filter((hit) => hit.field === "risk");
  }

  return hits.filter((hit) => {
    if (hit.field !== "risk") return false;
    if (SELLER_ACTION_SIGNALS.has(hit.signal)) return false;

    if (hit.signal === "customer_gone_quiet") return true;
    if (hit.signal === "timing_risk") return hasHardTimingEvidence(hit);
    if (hit.signal === "competitor") return hasHardCompetitorEvidence(hit);
    if (hit.signal === "price_objection") return hasHardPriceEvidence(hit);

    return false;
  });
}

function calculateConfidence(params: {
  temperature: Temperature;
  hits: TemperatureEvidenceHit[];
  dominantBlockers: TemperatureEvidenceHit[];
  customerEvidenceStrength: CustomerEvidenceStrength;
  hasStrongCustomerBuying: boolean;
  hasOnlySellerOrFairEvidence: boolean;
  hasContradiction: boolean;
  lostStage: boolean;
}) {
  const {
    temperature,
    hits,
    dominantBlockers,
    customerEvidenceStrength,
    hasStrongCustomerBuying,
    hasOnlySellerOrFairEvidence,
    hasContradiction,
    lostStage,
  } = params;

  let confidence = 0.55;

  if (lostStage) confidence = 0.9;
  if (dominantBlockers.length > 0) confidence = Math.max(confidence, 0.86);

  if (temperature === "hot" && hasStrongCustomerBuying) {
    confidence = Math.max(confidence, 0.82);
  }

  if (temperature === "warm" && customerEvidenceStrength === "moderate") {
    confidence = Math.max(confidence, 0.68);
  }

  if (temperature === "cold" && hits.length === 0) {
    confidence = 0.58;
  }

  if (customerEvidenceStrength === "strong") confidence += 0.08;
  if (customerEvidenceStrength === "none") confidence -= 0.12;
  if (hasOnlySellerOrFairEvidence) confidence -= 0.15;
  if (hasContradiction) confidence -= 0.1;

  return round2(clamp(confidence, 0.2, 0.98));
}

function calculateScore(params: {
  temperature: Temperature;
  lead: TemperatureLead;
  hits: TemperatureEvidenceHit[];
  dominantBlockers: TemperatureEvidenceHit[];
  hasStrongCustomerBuying: boolean;
  hasQualification: boolean;
  hasPain: boolean;
  hasContradiction: boolean;
  hasOnlySellerOrFairEvidence: boolean;
}) {
  const {
    temperature,
    lead,
    hits,
    dominantBlockers,
    hasStrongCustomerBuying,
    hasQualification,
    hasPain,
    hasContradiction,
    hasOnlySellerOrFairEvidence,
  } = params;

  const riskCount = hits.filter((hit) => hit.field === "risk").length;
  const customerPositiveCount = hits.filter(isDirectCustomerPositive).length;

  if (temperature === "cold") {
    let score = isLostStage(lead.stage) ? 8 : 24;

    score -= dominantBlockers.length * 5;
    score -= riskCount * 2;

    if (customerPositiveCount > 0) score += 6;
    if (hasStrongCustomerBuying) score += 5;
    if (hasOnlySellerOrFairEvidence) score -= 3;

    return clamp(Math.round(score), 0, 39);
  }

  if (temperature === "warm") {
    let score = 52;

    if (customerPositiveCount > 0) score += 8;
    if (hasPain) score += 5;
    if (hasQualification) score += 6;
    if (hasStrongCustomerBuying) score += 8;
    if (stageSuggestsProgress(lead.stage)) score += 3;

    score -= riskCount * 5;
    if (hasContradiction) score -= 4;
    if (hasOnlySellerOrFairEvidence) score -= 8;

    return clamp(Math.round(score), 40, 74);
  }

  let score = 78;

  if (hasStrongCustomerBuying) score += 7;
  if (hasQualification) score += 5;
  if (hasPain) score += 3;
  if (isWonStage(lead.stage)) score += 10;

  score -= riskCount * 4;
  if (hasContradiction) score -= 5;

  return clamp(Math.round(score), 75, 100);
}

export function analyzeTemperature(
  lead: TemperatureLead,
  hits: TemperatureEvidenceHit[],
): TemperatureAnalysis {
  const lostStage = isLostStage(lead.stage);
  const wonStage = isWonStage(lead.stage);

  const positiveHits = hits.filter((hit) => hit.field === "positive");
  const riskHits = hits.filter((hit) => hit.field === "risk");

  const customerPositiveHits = hits.filter(isDirectCustomerPositive);
  const strongCustomerBuyingHits = hits.filter(isStrongBuyingHit);

  const hasStrongCustomerBuying = strongCustomerBuyingHits.length > 0;
  const hasQualification = hits.some((hit) => QUALIFICATION_SIGNALS.has(hit.signal));
  const hasPain = hits.some((hit) => PAIN_SIGNALS.has(hit.signal));

  const hasNonSellerPositive = positiveHits.some((hit) => hit.source_kind !== "seller");

  const dominantBlockers = findDominantBlockers(lead, hits);

  const customerEvidenceStrength = detectCustomerEvidenceStrength(hits);
  const hasCustomerEvidence = hits.some((hit) => hit.source_kind === "customer");
  const hasOnlySellerOrFairEvidence = hits.length > 0 && !hasCustomerEvidence;
  const hasContradiction = positiveHits.length > 0 && riskHits.length > 0;

  let temperature: Temperature;
  const rationaleParts: string[] = [];
  const scoreFactors: string[] = [];

  if (lostStage) {
    temperature = "cold";
    rationaleParts.push("Estagio Perdido prevalece como gate frio.");
    scoreFactors.push("stage_perdido");
  } else if (dominantBlockers.length > 0) {
    temperature = "cold";
    rationaleParts.push("Existe bloqueador dominante recente que impede classificar como oportunidade ativa.");
    scoreFactors.push("dominant_blocker");
  } else if (wonStage && hasCustomerEvidence) {
    temperature = "hot";
    rationaleParts.push("Estagio ganho com evidencia detectada sustenta maturidade alta.");
    scoreFactors.push("stage_ganho");
  } else if (hasStrongCustomerBuying && customerEvidenceStrength === "strong") {
    temperature = "hot";
    rationaleParts.push("Ha sinal forte do cliente indicando progressao comercial concreta.");
    scoreFactors.push("strong_customer_buying_signal");
  } else if (hasNonSellerPositive || stageSuggestsProgress(lead.stage)) {
    temperature = "warm";
    rationaleParts.push("Ha interesse ou dor vindo do cliente/feira, mas ainda falta combinacao forte de compromisso, autoridade, budget ou timeline.");
    scoreFactors.push("interest_without_full_commitment");
  } else {
    temperature = "cold";
    rationaleParts.push("Nao ha evidencia suficiente de intencao comercial ativa.");
    scoreFactors.push("weak_or_missing_intent");
  }

  if (temperature === "hot" && customerEvidenceStrength !== "strong") {
    temperature = "warm";
    rationaleParts.push("Rebaixado de hot para warm porque a evidencia direta do cliente nao e forte.");
    scoreFactors.push("hot_guardrail_customer_evidence");
  }

  if (hasOnlySellerOrFairEvidence && temperature === "hot") {
    temperature = "warm";
    rationaleParts.push("Rebaixado porque sinais de vendedor/feira nao provam urgencia do cliente.");
    scoreFactors.push("seller_or_fair_only_guardrail");
  }

  if (hasContradiction) {
    rationaleParts.push("Ha sinais positivos e riscos ao mesmo tempo; score foi reduzido por contradicao.");
    scoreFactors.push("mixed_positive_and_risk_signals");
  }

  const confidence = calculateConfidence({
    temperature,
    hits,
    dominantBlockers,
    customerEvidenceStrength,
    hasStrongCustomerBuying,
    hasOnlySellerOrFairEvidence,
    hasContradiction,
    lostStage,
  });

  const score = calculateScore({
    temperature,
    lead,
    hits,
    dominantBlockers,
    hasStrongCustomerBuying,
    hasQualification,
    hasPain,
    hasContradiction,
    hasOnlySellerOrFairEvidence,
  });

  return {
    temperature,
    score,
    confidence,
    customerEvidenceStrength,
    positiveSignals: uniqueSignals(positiveHits),
    blockingSignals: uniqueSignals(dominantBlockers.length ? dominantBlockers : riskHits),
    rationale: rationaleParts.join(" "),
    scoreFactors,
  };
}
