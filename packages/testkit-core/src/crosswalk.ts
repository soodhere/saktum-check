// v0.9: Saktum's evidence mapped to the frameworks organisations are held to. Saktum SUPPORTS EVIDENCE for these
// obligations; it never establishes compliance, which depends on the organisation's own assessment (and, for the EU AI
// Act, on whether a system is high-risk). Coverage is stated honestly: covered, partly covered, or not covered.
export type Coverage = "covered" | "partial" | "gap";
export interface CrosswalkItem { ref: string; obligation: string; coverage: Coverage; evidence: string; commands: string[] }
export interface Framework { id: string; name: string; note: string; items: CrosswalkItem[] }

const I = (ref: string, obligation: string, coverage: Coverage, evidence: string, commands: string[]): CrosswalkItem => ({ ref, obligation, coverage, evidence, commands });

export const FRAMEWORKS: Framework[] = [
  { id: "eu-ai-act", name: "EU AI Act", note: "Most obligations apply to high-risk AI systems; whether a system is high-risk is the organisation's assessment.", items: [
    I("Art. 9", "Risk management", "partial", "Risk tiers R0\u2013R4 for servers and agents, policy ceilings, the executive assessment", ["saktum check", "saktum assess"]),
    I("Art. 12", "Record-keeping (automatic logging)", "covered", "Signed, hash-chained receipts of every agent tool call, with the decision and its reason", ["saktum proxy", "saktum receipts verify"]),
    I("Art. 13", "Transparency and information to deployers", "partial", "Passports, manifests and plain-language mandates", ["saktum passport", "saktum manifest create"]),
    I("Art. 14", "Human oversight", "covered", "Autonomy levels, signed approvals of exact actions, revocation (the stop button)", ["saktum agent approve", "saktum agent revoke"]),
    I("Art. 15", "Accuracy, robustness and cybersecurity", "partial", "Conformance and security checks of tools; containment of manipulated agents by mandates (not model accuracy)", ["saktum check", "saktum demo"]),
    I("Art. 26", "Obligations of deployers (monitoring, logs)", "covered", "Monitoring of approved tools, receipts retained by the deployer, OpenTelemetry export", ["saktum watch", "saktum receipts export --otel"]),
    I("Art. 50", "Transparency for certain AI systems", "gap", "Not in scope: disclosure to people interacting with AI is the deployer's interface", [])] },
  { id: "nist-ai-rmf", name: "NIST AI RMF 1.0", note: "Voluntary framework; functions Govern, Map, Measure, Manage.", items: [
    I("GOVERN", "Policies, accountability, third-party risk", "covered", "Policy as code with exceptions; identity chains to accountable people and organisations; operator countersignatures", ["saktum fleet --policy", "saktum identity verify"]),
    I("MAP", "Context, inventory and risk categorisation", "partial", "Inventory of MCP servers across machines, capability profiles, risk tiers (agent inventory planned)", ["saktum scan-config", "saktum fleet"]),
    I("MEASURE", "Testing, evaluation and monitoring", "partial", "Conformance, security, functional and readiness checks; track records from receipts (no model evaluation)", ["saktum check", "saktum kpi"]),
    I("MANAGE", "Risk treatment, response and recovery", "covered", "Mandates, approvals, allowlists, monitoring alerts, revocation", ["saktum allowlist", "saktum watch", "saktum agent revoke"])] },
  { id: "iso-42001", name: "ISO/IEC 42001", note: "AI management system standard; certification is by accredited bodies.", items: [
    I("6.1", "Actions to address risks and opportunities", "partial", "Risk tiers, policy, assessment with recommendations", ["saktum assess"]),
    I("8", "Operation: planning and control", "covered", "Mandates and agreements enforced before every call", ["saktum proxy --enforce"]),
    I("9.1", "Monitoring, measurement, analysis and evaluation", "covered", "Receipts, KPIs, usage statements, monitoring", ["saktum kpi", "saktum usage", "saktum watch"]),
    I("9.2", "Internal audit", "partial", "Independently verifiable ledger, receipts and passports for auditors", ["saktum ledger verify", "saktum receipts verify"]),
    I("A.10", "Third-party and customer relationships", "covered", "Passports, manifests, signed agreements, Verifiable Credentials", ["saktum attest --vc", "saktum agreement verify"])] },
  { id: "iso-27001", name: "ISO/IEC 27001 (Annex A, 2022)", note: "Information security management; certification is by accredited bodies.", items: [
    I("A.5.15", "Access control", "covered", "Least-privilege mandates and task-scoped, short-lived agent credentials", ["saktum agent create --intent", "saktum identity issue --minutes --tools"]),
    I("A.5.19\u2013A.5.22", "Information security in supplier relationships", "covered", "Passports, attestations, monitoring and signed agreements for third-party MCP servers", ["saktum passport", "saktum watch", "saktum agreement verify"]),
    I("A.8.2", "Privileged access rights", "partial", "Approvals for risky actions, autonomy levels and revocation (agents; not human administrators)", ["saktum agent approve", "saktum agent revoke"]),
    I("A.8.15", "Logging", "covered", "Signed, chained receipts with input and output digests; checkpoints detect deletion", ["saktum receipts verify", "saktum receipts checkpoint"]),
    I("A.8.16", "Monitoring activities", "covered", "Daily monitoring of approved servers, result flags, OpenTelemetry export", ["saktum watch", "saktum receipts export --otel"]),
    I("A.8.25\u2013A.8.28", "Secure development (including AI coding agents)", "partial", "Repository rules checked before every coding-agent action; work receipts on pull requests", ["saktum rules init", "saktum receipts pr-summary"]),
    I("A.8.24", "Use of cryptography", "partial", "Ed25519 signatures, keys in OS keychains or external key services (confidentiality at rest is the customer's storage)", ["saktum self-verify"])] },
  { id: "soc2", name: "SOC 2 (Trust Services Criteria 2017, revised points of focus 2022)", note: "AICPA criteria; the report is issued by an independent auditor. Saktum supplies evidence for agent and AI-tool controls only.", items: [
    I("CC6.1", "Logical access: restrict access to information assets", "partial", "Least-privilege agent mandates, repository rules for coding agents, scoped short-lived credentials", ["saktum agent create --intent", "saktum rules init", "saktum identity issue --minutes --tools"]),
    I("CC6.2\u2013CC6.3", "Register, authorise and remove access", "partial", "Owner-signed mandates with expiry, revocation and signed reinstatement; agent inventory", ["saktum agents scan --gate", "saktum agent revoke"]),
    I("CC6.6", "Protect against threats from outside system boundaries", "partial", "Proxy and gateway enforcement before each call; secrets in arguments blocked; untrusted-content flows need approval", ["saktum proxy --enforce --flows", "saktum gateway serve"]),
    I("CC6.8", "Prevent or detect unauthorised or malicious software", "partial", "Look-alike package warnings, provenance and install-script checks, exposure assessment of agent set-ups", ["saktum exposure", "saktum check"]),
    I("CC7.2", "Monitor system components for anomalies", "partial", "Signed receipts, breaker and quarantine signals, daily re-checks of approved servers", ["saktum receipts verify", "saktum watch"]),
    I("CC8.1", "Authorise, test and approve changes", "partial", "Two-person approvals for risky agent actions, signed policies, coding-agent rules that ask before pushes and deploys", ["saktum agent approve", "saktum policy sign", "saktum hook claude-code"]),
    I("CC9.2", "Assess and manage vendor and business-partner risk", "partial", "Passports, attestations and monitoring for third-party MCP servers", ["saktum passport", "saktum watch"])] },
  { id: "osfi-e23", name: "OSFI E-23 (Canada)", note: "Model risk management for federally regulated financial institutions, including AI; applicability and dates per OSFI.", items: [
    I("Inventory", "Model inventory", "covered", "Agent and MCP server inventories across the organisation", ["saktum agents scan", "saktum fleet"]),
    I("Risk rating", "Risk-based model classification", "covered", "Risk tiers R0\u2013R4 for servers and agents; policy ceilings", ["saktum check", "saktum fleet --policy"]),
    I("Governance", "Accountability and roles", "covered", "Identity chains to accountable people and organisations; operator countersignatures", ["saktum identity verify", "saktum agent cosign"]),
    I("Monitoring", "Ongoing monitoring across the lifecycle", "covered", "Track records, maturity levels, daily monitoring, receipts", ["saktum passport --agent", "saktum watch"]),
    I("Explainability", "Explainability and transparency", "partial", "Every decision carries a reason and rationale (actions, not model internals)", ["saktum receipts summary"]),
    I("Third parties", "Third-party and vendor models", "partial", "Passports and attestations for third-party tools (the models themselves are out of scope)", ["saktum passport", "saktum attest --vc"])] },
  { id: "ca-sb53", name: "California SB 53", note: "Applies to frontier AI model developers, not to organisations running agents; listed so readers see it was considered.", items: [
    I("Scope", "Frontier developer transparency and safety frameworks", "gap", "Not applicable to Saktum's users (agents and tools, not frontier model training)", [])] },
  { id: "owasp-asi", name: "OWASP Top 10 for Agentic Applications (2026)", note: "Honestly scored self-assessment, not a certification. ASI04 (agentic supply chain, including MCP servers) is Saktum's strongest area. Traceability is listed as an extension, not an eleventh OWASP item.", items: [
    I("ASI01", "Agent goal hijack", "partial", "Tool results checked for hidden instructions and withheld on request; mandates bound what a hijacked agent can do; refusals steer it back. No inspection of model inputs", ["saktum proxy --quarantine-results", "saktum check"]),
    I("ASI02", "Tool misuse and exploitation", "covered", "Every call decided before it runs: mandates, action classes, rules, required fields, Cedar policies, quorum approvals of one exact action, scoped credentials, tool pinning", ["saktum proxy --enforce", "saktum draft"]),
    I("ASI03", "Identity and privilege abuse", "covered", "Identity chains to accountable people and organisations, identity-provider (OIDC) users named in receipts, domain verification, task- and resource-scoped short-lived credentials, permissions that follow the person, delegation depth", ["saktum identity issue", "saktum proxy --on-behalf-of"]),
    I("ASI04", "Agentic supply chain vulnerabilities", "covered", "MCP server checks, look-alike package warnings, passports, maturity levels with provenance, pinned tool fingerprints, monitoring for silent changes, the monthly census. Not covered: SBOMs of the agent's own dependencies", ["saktum check", "saktum watch", "saktum passport"]),
    I("ASI05", "Unexpected code execution", "partial", "Code changes, deploys and destructive SQL or Kubernetes operations ask a person first; secrets refused in arguments. No sandboxing", ["saktum proxy --enforce"]),
    I("ASI06", "Memory and context poisoning", "partial", "Poisoned tool results withheld before they enter the agent's context; signed memory snapshots with drift refusal and expiry. Not covered: judging whether memory content is true", ["saktum proxy --quarantine-results"]),
    I("ASI07", "Insecure inter-agent communication", "partial", "Verified identity chains, signed agreements, handoff provenance; an A2A proxy with method allow-lists, secret guard, signed caller authentication (fresh, body-bound, replay-protected) and signed receipts. No hardware attestation of agents", ["saktum proxy --agreement", "saktum receipts trace"]),
    I("ASI08", "Cascading agent failures", "partial", "Circuit breaker after repeated refusals or failures, cluster limits shared by agents, call limits, stop and reinstatement", ["saktum proxy --breaker", "saktum proxy --cluster"]),
    I("ASI09", "Human-agent trust exploitation", "partial", "Approvals of exactly one action (passkey, two people), shown as the exact action and pushed to Slack or Teams; required citations, review sampling, toxic-flow rules. The approval experience depends on the deployment", ["saktum approvals serve"]),
    I("ASI10", "Rogue agents", "partial", "Automatic quarantine on several signals (refusal rate, secrets seen, repeated toxic-flow attempts), circuit breaker, revocation with signed reinstatement, trust scores, self-correction metrics. No model-level behavioural analysis", ["saktum agent revoke", "saktum kpi"]),
    I("EXT-TRACE", "Traceability (extension)", "covered", "Signed hash-chained receipts for every decision, checkpoints, witnesses, countersignatures, TRACE records, evidence packages, browser verification", ["saktum receipts verify", "saktum receipts trace-record"]),
  ] },
  { id: "owasp-llm", name: "OWASP Top 10 for LLM Applications (2025)", note: "Mapped for agents' tool use; model-level risks are out of scope.", items: [
    I("LLM01", "Prompt injection", "partial", "Hidden-instruction checks on tools; mandates contain a manipulated agent (detection inside models is out of scope)", ["saktum check", "saktum demo"]),
    I("LLM02", "Sensitive information disclosure", "partial", "Personal and classified data enforced per recipient; secrets never printed; argument digests only", ["saktum proxy --enforce"]),
    I("LLM03", "Supply chain", "covered", "Provenance and install-script checks, maturity levels, SBOMs, the census", ["saktum check", "saktum passport"]),
    I("LLM06", "Excessive agency", "covered", "Least-privilege mandates, autonomy levels, approvals, revocation", ["saktum agent create --intent", "saktum agent approve"]),
    I("LLM10", "Unbounded consumption", "covered", "Daily limits, prepaid token metering, context-cost and ROI analysis", ["saktum proxy --wallet", "saktum roi"])] },
  { id: "dora-nis2", name: "DORA and NIS2", note: "EU financial-sector (DORA) and critical-sector (NIS2) resilience rules.", items: [
    I("DORA Art. 28", "ICT third-party risk and the register of information", "partial", "Inventory of AI tools, passports, agreements, monitoring of third-party servers", ["saktum fleet", "saktum watch"]),
    I("NIS2 Art. 21", "Risk-management measures incl. supply-chain security", "partial", "Supply-chain checks, allowlists pinned to tool fingerprints, incident evidence", ["saktum allowlist", "saktum check"])] },
  { id: "gdpr-dpdp", name: "GDPR and India's DPDP Act", note: "Data protection; lawful basis and notices are the controller's responsibility.", items: [
    I("GDPR Art. 5(1)(b)", "Purpose limitation", "partial", "Mandates state the purpose; personal data goes only to permitted recipients", ["saktum agent create --intent"]),
    I("GDPR Art. 30", "Records of processing", "partial", "Receipts record which personal-data fields went to whom (digests, not values)", ["saktum receipts summary"]),
    I("GDPR Art. 32 / DPDP", "Security of processing; reasonable safeguards", "partial", "Enforcement before each call, signed evidence, revocation", ["saktum proxy --enforce"])] }
];

export function crosswalk(id = "all"): Framework[] { return id === "all" ? FRAMEWORKS : FRAMEWORKS.filter((f) => f.id === id); }
export function coverageSummary(f: Framework) { const n = (c: Coverage) => f.items.filter((i) => i.coverage === c).length; return { covered: n("covered"), partial: n("partial"), gap: n("gap"), total: f.items.length }; }
export const DISCLAIMER = "Saktum supports evidence for these obligations; it does not establish compliance, which depends on your own assessment and advisers.";
