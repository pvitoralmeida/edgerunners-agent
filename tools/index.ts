import { analyzeLead } from "./analyzeLead";
import { updateLead } from "./updateLead";
import { getLead, listLeads } from "./vetraCrm";

/**
 * Agent Tools Registry
 *
 * Register your tools here. The key should match the tool's 'id'.
 */
export const tools = {
  list_vetra_leads: listLeads,
  get_vetra_lead: getLead,
  analyze_vetra_lead: analyzeLead,
  update_vetra_lead: updateLead,
};
