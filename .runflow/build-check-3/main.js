import { Agent, identify, log, ociGenai, track } from "@runflow-ai/sdk";
import { systemPrompt } from "./prompts";
import { analyzeVetraLead, formatLeadAnalysis } from "./tools/analyzeLead";
import { tools } from "./tools";
const MAX_DIRECT_ANALYSIS_LEADS = 8;
/**
 * vetra-lead - AI Agent powered by Runflow SDK
 */
const agent = new Agent({
    name: "vetra-lead",
    model: ociGenai("meta.llama-3.3-70b-instruct"),
    instructions: systemPrompt,
    tools,
    maxToolIterations: 3,
    // Memory - stores conversation history per session
    memory: {
        maxTurns: 3,
    },
    // Observability - traces every LLM call, tool execution and memory access
    // 'full' is the default; change to 'standard' (truncated) or 'minimal' (off)
    observability: "standard",
});
function getDirectAnalyzeLeadIds(message) {
    if (!/analy[sz]e?_?vetra_?lead|analisar|analise/i.test(message)) {
        return [];
    }
    const ids = message.match(/\bL-\d{3}\b/gi) || [];
    return [...new Set(ids.map((id) => id.toUpperCase()))].slice(0, MAX_DIRECT_ANALYSIS_LEADS);
}
export async function main(input) {
    const { message, sessionId } = input;
    // Identify groups all logs, traces and memory under this user.
    identify("demo-user@example.com");
    log("Processing message", { sessionId, messageLength: message.length });
    const directLeadIds = getDirectAnalyzeLeadIds(message);
    if (directLeadIds.length > 0) {
        const reports = [];
        for (const leadId of directLeadIds) {
            const analysis = await analyzeVetraLead(leadId);
            reports.push(formatLeadAnalysis(analysis));
        }
        const suffix = directLeadIds.length === MAX_DIRECT_ANALYSIS_LEADS
            ? "\n\nObservacao: limitei a analise direta aos primeiros 8 leads pedidos para manter o teste legivel."
            : "";
        track("direct_lead_analysis", {
            leadIds: directLeadIds,
            count: directLeadIds.length,
            model: "deterministic-tool-path",
            hasSession: !!sessionId,
        });
        return {
            message: reports.join("\n\n---\n\n") + suffix,
            metadata: {
                directToolPath: true,
                tool: "analyze_vetra_lead",
                leadIds: directLeadIds,
            },
        };
    }
    const result = await agent.process({ message, sessionId });
    track("message_processed", {
        model: "meta.llama-3.3-70b-instruct",
        hasSession: !!sessionId,
    });
    return result;
}
export default main;
