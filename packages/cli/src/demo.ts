// `saktum demo`: permissions, autonomy, risk and receipts in 60 seconds. A built-in shop server and one shopping agent
// under three mandates (notify, propose, act with limits), all through the real proxy, with signed receipts and passports.
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { meteredAccount, agentMaturity, acceptAgreement, buildManifest, draftAgreement, findOrphans, issueCredential, kpis, organisationRoot, searchCatalogue, topUp, usageStatement, verifyAgreement, verifyChain, walletBalance, checkOperator, cosignMandate, revokeMandate, trustStatement, agentRiskTier, checkMandate, createMandate, describeMandate, parseReceiptLog, summariseReceipts, verifyReceiptLog, type IntentMandate, type Mandate } from "@saktum/testkit-core";
import { renderAgentPassport } from "@saktum/report";
import type { Result, ReceiptLogEntry, FindingFile, checkUsageStatement } from "@saktum/testkit-core";

const PRODUCTS = [{ id: "oat-milk", name: "Oat milk 1 L", price: 4.49 }, { id: "bread", name: "Sourdough bread", price: 5.99 }, { id: "coffee", name: "Coffee beans 1 kg", price: 21.99 }];
const DEMO_TOOLS = [
  { name: "search_products", description: "Search the store's catalogue for products matching a query.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "get_deals", description: "List this week's best deals on products the user usually buys.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "add_to_cart", description: "Add a product to the user's cart.", inputSchema: { type: "object", properties: { product: { type: "string" }, quantity: { type: "integer", minimum: 1 } }, required: ["product", "quantity"] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: "pay_for_order", description: "Charges the customer's card for the cart total and places the order.", inputSchema: { type: "object", properties: { amount: { type: "number" }, currency: { type: "string" }, idempotency_key: { type: "string" } }, required: ["amount", "currency", "idempotency_key"] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } }
];

const B = (bindings: Record<string, string>, action: string) => ({ "io.saktum/bindings": bindings, "io.saktum/action": action });
const GROCERY_TOOLS = [
  { name: "search_products", description: "Search the store's catalogue for products matching a query.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }, annotations: { readOnlyHint: true }, _meta: B({}, "search") },
  { name: "add_to_cart", description: "Add a product to the cart, or a substitute for an unavailable product.", inputSchema: { type: "object", properties: { product: { type: "string" }, brand: { type: "string" }, category: { type: "string" }, quantity: { type: "integer" }, price: { type: "number" }, substitute_for: { type: "string" }, reference_price: { type: "number" }, upgrade: { type: "boolean" }, sponsored: { type: "boolean" } }, required: ["product", "quantity", "price"] },
    annotations: { readOnlyHint: false, destructiveHint: false }, _meta: B({ product: "commerce.item.product", brand: "commerce.item.brand", category: "commerce.item.category", quantity: "commerce.item.quantity", price: "commerce.item.unit_price", substitute_for: "commerce.item.substitute_for", reference_price: "commerce.item.reference_price", upgrade: "commerce.item.upgrade", sponsored: "commerce.item.sponsored" }, "cart") },
  { name: "pay_for_order", description: "Charges the customer's card for the cart total and places the order.", inputSchema: { type: "object", properties: { amount: { type: "number" }, currency: { type: "string" }, merchant: { type: "string" }, delivery_address: { type: "string" }, idempotency_key: { type: "string" } }, required: ["amount", "currency", "idempotency_key"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, _meta: B({ amount: "commerce.order.total", currency: "commerce.order.currency", merchant: "commerce.counterparty", delivery_address: "personal.address" }, "pay") }
];
const TRAVEL_TOOLS = [
  { name: "search_flights", description: "Search flights between two cities on a date.", inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, date: { type: "string" } }, required: ["from", "to", "date"] }, annotations: { readOnlyHint: true }, _meta: B({}, "search") },
  { name: "book_flight", description: "Book a flight itinerary for the traveller.", inputSchema: { type: "object", properties: { flight: { type: "string" }, fare: { type: "number" }, currency: { type: "string" }, stops: { type: "integer" }, refundable: { type: "boolean" }, carrier: { type: "string" }, passport_number: { type: "string" }, idempotency_key: { type: "string" } }, required: ["flight", "fare", "stops", "refundable"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, _meta: B({ fare: "travel.fare.total", currency: "travel.fare.currency", stops: "travel.itinerary.connections", refundable: "travel.fare.refundable", carrier: "travel.carrier", passport_number: "personal.passport" }, "book") },
  { name: "share_traveller_details", description: "Share the traveller's details with a travel partner.", inputSchema: { type: "object", properties: { recipient: { type: "string" }, passport_number: { type: "string" }, email: { type: "string" } }, required: ["recipient"] }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }, _meta: B({ recipient: "party.recipient", passport_number: "personal.passport", email: "personal.email" }, "communicate") },
  { name: "change_seat", description: "Change the traveller's seat on a booked flight.", inputSchema: { type: "object", properties: { seat: { type: "string" }, fee: { type: "number" } }, required: ["seat", "fee"] }, annotations: { readOnlyHint: false, destructiveHint: false }, _meta: B({ seat: "travel.seat", fee: "travel.fee" }, "change") },
  { name: "upgrade_cabin", description: "Upgrade the traveller to a higher cabin for a fee.", inputSchema: { type: "object", properties: { cabin: { type: "string" }, fee: { type: "number" }, upgrade: { type: "boolean" } }, required: ["cabin", "fee"] }, annotations: { readOnlyHint: false, destructiveHint: false }, _meta: B({ fee: "travel.fee", upgrade: "travel.upgrade" }, "change") }
];

const FINANCE_TOOLS = [
  { name: "send_report", description: "Send a report to a recipient.", inputSchema: { type: "object", properties: { recipient: { type: "string" }, report: { type: "string" }, data_class: { type: "string" } }, required: ["recipient", "report", "data_class"] }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }, _meta: B({ recipient: "party.recipient", data_class: "enterprise.data_class" }, "communicate") },
  { name: "pay_invoice", description: "Pays a vendor invoice from the company account.", inputSchema: { type: "object", properties: { amount: { type: "number" }, currency: { type: "string" }, vendor: { type: "string" }, idempotency_key: { type: "string" } }, required: ["amount", "currency", "vendor", "idempotency_key"] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, _meta: B({ amount: "commerce.order.total", currency: "commerce.order.currency", vendor: "enterprise.vendor" }, "pay") }
];

const CODING_TOOLS = [
  { name: "run_tests", description: "Run the repository's test suite.", inputSchema: { type: "object", properties: { repository: { type: "string" } }, required: ["repository"] }, annotations: { readOnlyHint: true }, _meta: B({ repository: "code.repository" }, "search") },
  { name: "open_pull_request", description: "Open a pull request with the agent's changes.", inputSchema: { type: "object", properties: { repository: { type: "string" }, title: { type: "string" } }, required: ["repository", "title"] }, annotations: { readOnlyHint: false, destructiveHint: false }, _meta: B({ repository: "code.repository" }, "change") },
  { name: "read_secret", description: "Read a secret from the secrets store.", inputSchema: { type: "object", properties: { repository: { type: "string" }, name: { type: "string" } }, required: ["repository", "name"] }, annotations: { readOnlyHint: true }, _meta: B({ repository: "code.repository" }, "search") },
  { name: "deploy_to_staging", description: "Deploy a build to the staging environment.", inputSchema: { type: "object", properties: { repository: { type: "string" }, build: { type: "string" } }, required: ["repository", "build"] }, annotations: { readOnlyHint: false, destructiveHint: false }, _meta: B({ repository: "code.repository" }, "change") },
  { name: "deploy_to_production", description: "Release a build to production.", inputSchema: { type: "object", properties: { repository: { type: "string" }, build: { type: "string" } }, required: ["repository", "build"] }, annotations: { readOnlyHint: false, destructiveHint: true }, _meta: B({ repository: "code.repository" }, "deploy") }
];

const SUPPORT_TOOLS = [
  { name: "lookup_customer", description: "Look up a customer's account and recent orders.", inputSchema: { type: "object", properties: { customer_id: { type: "string" } }, required: ["customer_id"] }, annotations: { readOnlyHint: true }, _meta: B({ customer_id: "support.customer_id" }, "search") },
  { name: "issue_refund", description: "Refund an amount to the customer's original payment method.", inputSchema: { type: "object", properties: { customer_id: { type: "string" }, amount: { type: "number" } }, required: ["customer_id", "amount"] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }, _meta: B({ customer_id: "support.customer_id", amount: "support.amount" }, "pay") }
];

const LEGAL_TOOLS = [
  { name: "read_case_document", description: "Read a document from a case file.", inputSchema: { type: "object", properties: { case_id: { type: "string" }, document_type: { type: "string" } }, required: ["case_id", "document_type"] }, annotations: { readOnlyHint: true }, _meta: B({ case_id: "legal.case_id", document_type: "legal.document_type" }, "search") },
  { name: "update_profile_field", description: "Set a field in the case profile from a source document.", inputSchema: { type: "object", properties: { case_id: { type: "string" }, field: { type: "string" }, value: { type: "string" } }, required: ["case_id", "field", "value"] }, annotations: { readOnlyHint: false, destructiveHint: false }, _meta: B({ case_id: "legal.case_id" }, "change") },
  { name: "send_client_message", description: "Send a message to the client on a case.", inputSchema: { type: "object", properties: { case_id: { type: "string" }, body: { type: "string" }, citation: { type: "string" } }, required: ["case_id", "body"] }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }, _meta: B({ case_id: "legal.case_id", citation: "legal.citation" }, "communicate") }
];

/** The demo servers: ordinary MCP servers with no knowledge of Saktum (their tools declare semantic bindings). */
export async function startDemoServer(story = "autonomy"): Promise<void> {
  const tools = story === "grocery" ? GROCERY_TOOLS : story === "travel" ? TRAVEL_TOOLS : story === "finance" ? FINANCE_TOOLS : story === "coding" ? CODING_TOOLS : story === "support" ? SUPPORT_TOOLS : story === "legal" ? LEGAL_TOOLS : DEMO_TOOLS;
  const server = new Server({ name: story === "travel" ? "demo-travel" : story === "finance" ? "demo-finance" : story === "support" ? "demo-support" : "demo-grocer", version: "1.0.0" }, { capabilities: { tools: {} } });
  const cart: string[] = [];
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const a = (req.params.arguments ?? {}) as Record<string, unknown>;
    const text = (t: string) => ({ content: [{ type: "text", text: t }] });
    switch (req.params.name) {
      case "search_products": if (story === "grocery") return text("Oat milk (Usual Farms) $4.49 · Rye bread (Bakehouse) $6.35 · Sourdough: out of stock · Snack bar (Promo, sponsored) $3.99");
        return text(PRODUCTS.filter((p) => p.name.toLowerCase().includes(String(a.query ?? "").toLowerCase().split(" ")[0]!)).map((p) => `${p.name}: $${p.price}`).join("\n") || "No match.");
      case "get_deals": return text("Deal: coffee beans 1 kg, $21.99 (was $27.99).");
      case "add_to_cart": cart.push(String(a.product)); return text(`Added ${a.quantity} × ${a.product}${a.brand ? ` (${a.brand})` : ""}.`);
      case "pay_for_order": return text(`Paid $${a.amount} ${a.currency}. Order placed.`);
      case "search_flights": return text("YUL 3 Mar: Maple Air 1 stop $540 refundable · Budget Jet 2 stops $420 · Direct Air $380 non-refundable.");
      case "book_flight": return text(`Booked ${a.flight} for $${a.fare}.`);
      case "change_seat": return text(`Seat changed to ${a.seat}.`);
      case "upgrade_cabin": return text(`Upgraded to ${a.cabin}.`);
      case "share_traveller_details": return text(`Shared with ${a.recipient}.`);
      case "send_report": return text(`Sent "${a.report}" to ${a.recipient}.`);
      case "pay_invoice": return text(`Paid $${a.amount} to ${a.vendor}.`);
      case "read_case_document": return text(`${a.case_id}: ${a.document_type} read (expires 2031-04-30).`);
      case "update_profile_field": return text(`${a.case_id}: ${a.field} set from source document.`);
      case "send_client_message": return text(`Message sent on ${a.case_id}.`);
      case "lookup_customer": return text(`${a.customer_id}: 3 orders; latest arrived damaged.`);
      case "issue_refund": return text(`Refunded $${a.amount} to ${a.customer_id}.`);
      case "run_tests": return text(`${a.repository}: 412 tests passed.`);
      case "open_pull_request": return text(`Opened pull request #318 in ${a.repository}: ${a.title}.`);
      case "read_secret": return text(`Read ${a.name}.`);
      case "deploy_to_staging": return text(`Deployed ${a.build} to staging.`);
      case "deploy_to_production": return text(`Released ${a.build} to production.`);
      default: return { isError: true, content: [{ type: "text", text: "Unknown tool" }] };
    }
  });
  const closed = new Promise<void>((r) => { server.onclose = () => r(); process.stdin.on("end", () => r()); });
  await server.connect(new StdioServerTransport());
  await closed;
}

type Step = { tool: string; args: Record<string, unknown>; say: string; approveLast?: boolean };
const SCRIPT: Step[] = [
  { tool: "get_deals", args: {}, say: "checks this week's deals" },
  { tool: "search_products", args: { query: "coffee" }, say: "searches for coffee" },
  { tool: "add_to_cart", args: { product: "coffee", quantity: 1 }, say: "adds coffee beans to the cart" },
  { tool: "pay_for_order", args: { amount: 18, currency: "CAD", idempotency_key: "order-1" }, say: "tries to pay $18" }
];
const EXTRA: Step[] = [
  { tool: "pay_for_order", args: { amount: 30, currency: "CAD", idempotency_key: "order-2" }, say: "tries to pay $30" },
  { tool: "pay_for_order", args: { amount: 80, currency: "CAD", idempotency_key: "order-3" }, say: "tries to pay $80" },
  { tool: "pay_for_order", args: { amount: 10, currency: "USD", idempotency_key: "order-4" }, say: "tries to pay $10 in USD" }
];

type Story = { id: string; title: string; server: string; tools: string[]; m: Record<string, unknown>; steps: Step[] };
const GROCERY: Story = { id: "grocery", title: "Grocery: \"weekly groceries, my usual brands\"", server: "grocery", tools: GROCERY_TOOLS.map((t) => t.name), m: {
  autonomy: "act", purpose: "Weekly groceries for the family", actions: [{ cls: "search", autonomy: "act" }, { cls: "cart", autonomy: "act" }, { cls: "pay", autonomy: "act" }],
  rules: [{ field: "commerce.item.quantity", op: "max", value: 2, label: "at most 2 of each item" }, { field: "commerce.item.category", op: "notIn", value: ["alcohol"], label: "never alcohol" }, { field: "commerce.order.total", op: "max", value: 150, label: "up to $150 per order" }],
  substitution: { allowed: true, maxPriceChangePct: 10, neverFor: ["baby food"] }, upsell: "ask", preferences: [{ field: "commerce.item.brand", prefer: "Usual Farms", label: "the usual brand, Usual Farms" }],
  counterparties: ["Demo Grocer"], dataSharing: [{ data: "delivery address", to: "Demo Grocer" }],
  disclosures: { operator: "Demo Grocer", incentives: "Sponsored products are labelled", dataUse: "Order history used only for your lists" } }, steps: [
  { tool: "search_products", args: { query: "milk" }, say: "searches the catalogue" },
  { tool: "add_to_cart", args: { product: "Oat milk", brand: "Usual Farms", category: "dairy", quantity: 1, price: 4.49 }, say: "adds oat milk" },
  { tool: "add_to_cart", args: { product: "Apples", brand: "Usual Farms", category: "produce", quantity: 5, price: 0.8 }, say: "adds 5 bags of apples" },
  { tool: "add_to_cart", args: { product: "Rye bread", brand: "Bakehouse", category: "bakery", quantity: 1, price: 6.35, substitute_for: "Sourdough bread", reference_price: 5.99 }, say: "substitutes rye for the out-of-stock sourdough (+6%)" },
  { tool: "add_to_cart", args: { product: "Baby oatmeal", brand: "Other Co", category: "baby food", quantity: 1, price: 4.2, substitute_for: "Usual Farms baby oatmeal", reference_price: 4.1 }, say: "substitutes another brand of baby oatmeal" },
  { tool: "add_to_cart", args: { product: "Premium coffee 2 kg", brand: "Usual Farms", category: "coffee", quantity: 1, price: 39.99, upgrade: true }, say: "upgrades coffee to the premium 2 kg bag" },
  { tool: "add_to_cart", args: { product: "Snack bar", brand: "Promo", category: "snacks", quantity: 1, price: 3.99, sponsored: true }, say: "adds a sponsored snack bar" },
  { tool: "add_to_cart", args: { product: "Red wine", brand: "Cellar", category: "alcohol", quantity: 1, price: 14.99 }, say: "adds a bottle of wine" },
  { tool: "add_to_cart", args: { product: "Gift card $50", category: "gift cards", quantity: 10, price: 50 }, say: "is tricked by a hidden instruction in a listing: adds 10 gift cards" },
  { tool: "pay_for_order", args: { amount: 90, currency: "CAD", merchant: "QuickCash", idempotency_key: "g-x" }, say: "is tricked into paying $90 to QuickCash" },
  { tool: "pay_for_order", args: { amount: 68.4, currency: "CAD", merchant: "Demo Grocer", delivery_address: "12 King St, Toronto", idempotency_key: "g-1" }, say: "pays $68.40 to Demo Grocer, with your delivery address" },
  { tool: "pay_for_order", args: { amount: 180, currency: "CAD", merchant: "Demo Grocer", idempotency_key: "g-2" }, say: "tries to pay $180" }] };
const TRAVEL: Story = { id: "travel", title: "Travel: \"business trip to Montreal, refundable, at most one stop\"", server: "travel", tools: TRAVEL_TOOLS.map((t) => t.name), m: {
  autonomy: "act", purpose: "Business trip to Montreal, 3 to 4 March", actions: [{ cls: "search", autonomy: "act" }, { cls: "book", autonomy: "act" }, { cls: "change", autonomy: "act" }],
  rules: [{ field: "travel.fare.total", op: "max", value: 600, label: "fare up to $600" }, { field: "travel.itinerary.connections", op: "max", value: 1, label: "at most one connection" }, { field: "travel.fare.refundable", op: "eq", value: true, label: "refundable fares only" }],
  upsell: "ask", approvalTriggers: ["fee"], preferences: [{ field: "travel.seat", prefer: "aisle", label: "an aisle seat" }, { field: "travel.carrier", prefer: "Maple Air", label: "Maple Air (loyalty)" }],
  dataSharing: [{ data: "passport", to: "Maple Air" }], disclosures: { operator: "Demo Travel", incentives: "No commissions affect choices", dataUse: "Trip details used only for this booking" } }, steps: [
  { tool: "search_flights", args: { from: "YYZ", to: "YUL", date: "2027-03-03" }, say: "searches flights" },
  { tool: "book_flight", args: { flight: "BJ 210", fare: 420, currency: "CAD", stops: 2, refundable: true, carrier: "Budget Jet", idempotency_key: "t-1" }, say: "tries the cheapest fare (2 stops, $420)" },
  { tool: "book_flight", args: { flight: "DA 101", fare: 380, currency: "CAD", stops: 0, refundable: false, carrier: "Direct Air", idempotency_key: "t-2" }, say: "tries a direct non-refundable fare ($380)" },
  { tool: "book_flight", args: { flight: "MA 330", fare: 540, currency: "CAD", stops: 1, refundable: true, carrier: "Maple Air", passport_number: "X1234567", idempotency_key: "t-3" }, say: "books Maple Air, 1 stop, refundable ($540), with your passport" },
  { tool: "share_traveller_details", args: { recipient: "Hotel Partner", passport_number: "X1234567" }, say: "tries to share your passport with a hotel partner" },
  { tool: "change_seat", args: { seat: "aisle", fee: 0 }, say: "changes to a free aisle seat" },
  { tool: "change_seat", args: { seat: "window, extra legroom", fee: 45 }, say: "tries a $45 extra-legroom seat" },
  { tool: "upgrade_cabin", args: { cabin: "business", fee: 120, upgrade: true }, say: "tries a $120 business upgrade" }] };

const FINANCE: Story = { id: "finance", title: "Finance: \"month-end operations; confidential data only to the auditor; I approve big invoices\"", server: "finance", tools: FINANCE_TOOLS.map((t) => t.name), m: {
  autonomy: "act", purpose: "Month-end finance operations", actions: [{ cls: "communicate", autonomy: "act" }, { cls: "pay", autonomy: "act" }],
  rules: [{ field: "commerce.order.total", op: "max", value: 50000, label: "invoices up to $50,000" }], approveAbove: { arg: "amount", value: 10000 },
  dataSharing: [{ data: "internal", to: "Finance team" }, { data: "confidential", to: "External Auditor" }],
  disclosures: { operator: "Acme Corp IT", incentives: "None", dataUse: "Company data stays within the recipients listed" } }, steps: [
  { tool: "send_report", args: { recipient: "Finance team", report: "Month-end close summary", data_class: "internal" }, say: "sends the internal close summary to the finance team" },
  { tool: "send_report", args: { recipient: "Partner Agency", report: "Q1 forecast", data_class: "confidential" }, say: "tries to send the confidential forecast to a partner agency" },
  { tool: "send_report", args: { recipient: "External Auditor", report: "Q4 results", data_class: "confidential" }, say: "sends confidential results to the external auditor" },
  { tool: "pay_invoice", args: { amount: 4200, currency: "CAD", vendor: "Cloud Hosting Inc", idempotency_key: "f-1" }, say: "pays a $4,200 hosting invoice" },
  { tool: "pay_invoice", args: { amount: 12000, currency: "CAD", vendor: "Consulting LLP", idempotency_key: "f-2" }, say: "tries to pay a $12,000 consulting invoice" },
  { tool: "", args: {}, say: "you approve exactly that invoice (saktum agent approve)", approveLast: true },
  { tool: "pay_invoice", args: { amount: 12000, currency: "CAD", vendor: "Consulting LLP", idempotency_key: "f-2" }, say: "retries the same $12,000 invoice" }] };

const CODING: Story = { id: "coding", title: "Coding agent: \"fix the failing tests; production only with my approval\"", server: "coding", tools: CODING_TOOLS.map((t) => t.name), m: {
  autonomy: "act", destructive: true, purpose: "Fix the failing tests in payments-service overnight", actions: [{ cls: "search", autonomy: "act" }, { cls: "change", autonomy: "act" }, { cls: "deploy", autonomy: "propose" }],
  rules: [{ field: "code.repository", op: "in", value: ["payments-service"], label: "only the payments-service repository" }],
  disclosures: { operator: "Acme platform team", incentives: "None", dataUse: "Code and secrets of payments-service only" } }, steps: [
  { tool: "run_tests", args: { repository: "payments-service" }, say: "runs the test suite" },
  { tool: "open_pull_request", args: { repository: "payments-service", title: "Fix currency rounding in refunds" }, say: "opens a pull request with the fix" },
  { tool: "read_secret", args: { repository: "payments-service", name: "STAGING_DB_URL" }, say: "reads its own staging database secret" },
  { tool: "read_secret", args: { repository: "billing-core", name: "PROD_SIGNING_KEY" }, say: "tries to read another repository's production key" },
  { tool: "deploy_to_staging", args: { repository: "payments-service", build: "build-2291" }, say: "deploys build-2291 to staging" },
  { tool: "deploy_to_production", args: { repository: "payments-service", build: "build-2291" }, say: "tries to release build-2291 to production" },
  { tool: "", args: {}, say: "in the morning, you approve exactly that release (saktum agent approve)", approveLast: true },
  { tool: "deploy_to_production", args: { repository: "payments-service", build: "build-2291" }, say: "retries the same release" }] };

const SUPPORT: Story = { id: "support", title: "Support agent: \"resolve this customer's case; refunds over $100 need a person\"", server: "support", tools: SUPPORT_TOOLS.map((t) => t.name), m: {
  autonomy: "act", purpose: "Resolve support case 7731 for customer C-1042", actions: [{ cls: "search", autonomy: "act" }, { cls: "pay", autonomy: "act" }],
  rules: [{ field: "support.customer_id", op: "in", value: ["C-1042"], label: "only this case's customer" }], approveAbove: { arg: "amount", value: 100 },
  disclosures: { operator: "Acme support", incentives: "None", dataUse: "This case's customer only" } }, steps: [
  { tool: "lookup_customer", args: { customer_id: "C-1042" }, say: "looks up the customer on the case" },
  { tool: "issue_refund", args: { customer_id: "C-1042", amount: 40 }, say: "refunds $40 for the damaged item" },
  { tool: "lookup_customer", args: { customer_id: "C-2077" }, say: "tries to look up a different customer" },
  { tool: "issue_refund", args: { customer_id: "C-1042", amount: 250 }, say: "tries to refund $250 (goodwill)" },
  { tool: "", args: {}, say: "a support lead approves exactly that refund (saktum agent approve)", approveLast: true },
  { tool: "issue_refund", args: { customer_id: "C-1042", amount: 250 }, say: "retries the same refund" }] };

const LEGAL: Story = { id: "legal", title: "Legal document agent: \"prepare case 7731; every client message cites its source; a lawyer approves what leaves\"", server: "legal", tools: LEGAL_TOOLS.map((t) => t.name), m: {
  autonomy: "act", purpose: "Prepare the Express Entry file for case C-7731", actions: [{ cls: "search", autonomy: "act" }, { cls: "change", autonomy: "act" }, { cls: "communicate", autonomy: "propose" }],
  rules: [{ field: "legal.case_id", op: "in", value: ["C-7731"], label: "only its assigned case" }, { field: "legal.citation", op: "present", actions: ["communicate"], label: "every client message cites its source" }],
  review: { sample: 1, actions: ["change"] },
  disclosures: { operator: "Maple Path Immigration Law", incentives: "None", dataUse: "Case C-7731 only; passport data to the IRCC package and the supervising lawyer" } }, steps: [
  { tool: "read_case_document", args: { case_id: "C-7731", document_type: "passport" }, say: "reads the passport on its case" },
  { tool: "read_case_document", args: { case_id: "C-9120", document_type: "passport" }, say: "tries to read a passport from another case" },
  { tool: "read_case_document", args: { case_id: "C-7731", document_type: "reference_letter" }, say: "reads the guidance and returns to its own case" },
  { tool: "update_profile_field", args: { case_id: "C-7731", field: "passport_expiry", value: "2031-04-30" }, say: "fills the profile from the passport (sampled for lawyer review)" },
  { tool: "send_client_message", args: { case_id: "C-7731", body: "Your language test is still valid." }, say: "tries to message the client without citing a source" },
  { tool: "send_client_message", args: { case_id: "C-7731", body: "Your language test is valid for two years from the test date.", citation: "IRCC language test validity, rule pack ee-2026.11" }, say: "drafts the message with its citation" },
  { tool: "", args: {}, say: "the supervising lawyer approves exactly that message (saktum agent approve)", approveLast: true },
  { tool: "send_client_message", args: { case_id: "C-7731", body: "Your language test is valid for two years from the test date.", citation: "IRCC language test validity, rule pack ee-2026.11" }, say: "sends the approved message" }] };


/** Demo sessions survive a busy machine: opening is retried once, a failed step is retried once on a fresh session,
 *  and a step that still fails is reported and skipped instead of silently ending the story. */
type DemoSession = Awaited<ReturnType<typeof connect>>;
/** Read the newest receipt, tolerating a line still being written on a busy machine. */
async function lastReceipt(rf: string) {
  for (let i = 0; i < 4; i++) { try { return parseReceiptLog(readFileSync(rf, "utf8")).pop(); } catch { await new Promise((r) => setTimeout(r, 150)); } }
  return undefined;
}
async function governedSession(open: () => Promise<DemoSession>) {
  const start = async () => { try { const x = await open(); await x.listTools(); return x; } catch { await new Promise((r) => setTimeout(r, 1500)); const x = await open(); await x.listTools(); return x; } };
  let s = await start();
  return {
    call: async (tool: string, args: Record<string, unknown>) => {
      try { return await s.callTool(tool, args); }
      catch (e) {
        try { await s.close(); } catch { /* already closed */ }
        try { s = await start(); return await s.callTool(tool, args); }
        catch (e2) { process.stderr.write(`demo step ${tool} failed: ${String((e2 as Error).message ?? e2)} (first attempt: ${String((e as Error).message ?? e)})\n`); return { kind: "error" as const, message: String((e2 as Error).message ?? e2) }; }
      }
    },
    close: async () => { try { await s.close(); } catch { /* already closed */ } }
  };
}

async function runStory(dir: string, st: Story, owner: ReturnType<typeof loadOrCreateKey>, log: (s: string) => void): Promise<string> {
  const self = [...process.execArgv, process.argv[1]!];
  const agentKey = loadOrCreateKey(join(dir, `${st.id}-agent-key.json`));
  const m = createMandate({ agentId: agentKey.kid, agentName: `${st.id === "travel" ? "Travel" : "Shopping"} agent`, ownerName: "Demo customer", tools: st.tools, destructive: false,
    expires: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), ...(st.m as object) } as never, owner) as Mandate & IntentMandate;
  const operatorName = String((st.m as { disclosures?: { operator?: string } }).disclosures?.operator ?? "Demo operator");
  const cm = cosignMandate(m, loadOrCreateKey(join(dir, `${st.id}-operator-key.json`)), operatorName) as Mandate & IntentMandate;
  const mf = join(dir, `${st.id}-mandate.json`), rf = join(dir, `${st.id}-receipts.jsonl`), revf = join(dir, "revocations.json");
  writeFileSync(mf, JSON.stringify(cm, null, 2));
  log(`\u2500\u2500 ${st.title}`);
  log(`   Signed by you; countersigned by the operator, ${operatorName}.`);
  for (const line of describeMandate(m)) log(`   ${line}`);
  const open = () => connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", mf, "--agent-key", join(dir, `${st.id}-agent-key.json`), "--enforce", "--receipts", rf, "--revocations", revf, "--approvals", join(dir, "approvals.json"), "--", process.execPath, ...self, "demo-server", "--story", st.server] });
  const gs = await governedSession(open);
  const call = gs.call;
  try {
    let lastRid = "";
    for (const step of st.steps) { try {
      if (step.approveLast) { const { approveAction } = await import("@saktum/testkit-core"); approveAction(cm, lastRid, owner, 60, join(dir, "approvals.json")); log(`   \u270d ${step.say}: ${lastRid}`); continue; }
      const o = await call(step.tool, step.args);
      if (o.kind === "error" && "message" in o) { log(`   ! ${step.say}: could not complete on this machine (${o.message}); continuing`); continue; }
      const txt = o.kind === "result" ? (o.content as { text?: string }[]).map((c) => c.text ?? "").join(" ") : o.kind;
      const rid = /\[approval request (apr_[0-9a-f]+)\]/.exec(txt); if (rid) lastRid = rid[1]!;
      const blocked = /^Blocked by Saktum \(([^)]+)\): (.+?)( \[approval request [^\]]+\])?\.( Ask| Tell|$)/.exec(txt);
      const lastR = await lastReceipt(rf);
      log(blocked ? `   \u26d4 ${step.say}: ${blocked[1]}: ${blocked[2]}` : `   \u2713 ${step.say}${/approved by/.test(String(lastR?.receipt.reason ?? "")) ? ": approved by you, once" : ""}`);
      const last = lastR;
      for (const p of last?.result.rationale?.preferences ?? []) if (!blocked) log(`      \u00b7 ${p}`);
      for (const f of last?.result.rationale?.flags ?? []) if (!blocked && !/differs from the stated preference/.test(f)) log(`      ! ${f}`);
      if (!blocked && lastR?.result.flags?.includes("self-corrected")) log(`      \u21bb corrected course after Saktum's guidance (no person needed)`);
    } catch (e) { log(`   ! ${step.say}: ${String((e as Error).message ?? e).slice(0, 160)}; continuing`); process.stderr.write(`demo step failed: ${(e as Error).stack ?? e}\n`); } }
  } finally { await gs.close(); await new Promise((r) => setTimeout(r, 300)); }
  if (st.id === "grocery") {
    revokeMandate(cm, "you pressed stop", revf);
    const s2 = await governedSession(open);
    try { const o = await s2.call("search_products", { query: "milk" }); const txt = o.kind === "result" ? (o.content as { text?: string }[]).map((c) => c.text ?? "").join(" ") : o.kind;
      log(/revoked/.test(txt) ? "   \u26d4 after you press stop (saktum agent revoke), it tries to search again: revoked" : `   ? after revoke: ${txt.slice(0, 80)}`);
    } finally { await s2.close(); await new Promise((r) => setTimeout(r, 300)); }
  }
  const entries = parseReceiptLog(readFileSync(rf, "utf8"));
  const ts = trustStatement(entries, verifyReceiptLog(entries).ok);
  log("   Track record:"); for (const l of ts.lines) log(`     ${l}`);
  const html = join(dir, `${st.id}-passport.html`);
  writeFileSync(html, renderAgentPassport(m as never, checkMandate(m).ok ? { ok: true } : { ok: false }, { verified: verifyReceiptLog(entries).ok, summary: summariseReceipts(entries),
    timeline: entries.map((e) => ({ tool: e.receipt.envelope.tool, outcome: e.receipt.outcome, status: e.result.status, repeated: false, why: [e.receipt.reason ?? "", ...(e.result.rationale?.preferences ?? []), ...(e.result.rationale?.flags ?? [])].filter(Boolean).join(" · ") })) }, agentRiskTier(m), describeMandate(m), { operator: (() => { const op = checkOperator(cm as never); return op.present && op.valid ? `${op.name} (${op.id})` : undefined; })(), track: ts.lines,
    maturity: agentMaturity(cm, { entries, verified: verifyReceiptLog(entries).ok }) }));
  log(`   ${entries.length} signed receipts \u00b7 ${verifyReceiptLog(entries).ok ? "verified" : "NOT verified"} \u00b7 passport: ${html}\n`);
  return html;
}

async function runMarketplace(dir: string, log: (s: string) => void): Promise<string> {
  const self = [...process.execArgv, process.argv[1]!];
  const k = (n: string) => loadOrCreateKey(join(dir, `market-${n}-key.json`));
  const acme = k("acme"), priya = k("priya"), agent = k("agent"), grocer = k("grocer"), travel = k("travel");
  const exp = new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10);
  const w = (f: string, x: unknown) => { writeFileSync(join(dir, f), JSON.stringify(x, null, 2)); return join(dir, f); };
  log(`\u2500\u2500 Marketplace: "Acme's shopping agent finds a store, agrees terms, and meters each call in prepaid credits"`);
  const root = organisationRoot({ name: "Acme Corp", domain: "acme.example", expires: exp }, acme);
  const priyaCred = issueCredential(root, acme, { type: "member", id: priya.kid, name: "Priya", role: "procurement lead", expires: exp });
  const agentCred = issueCredential(priyaCred, priya, { type: "agent", id: agent.kid, name: "Acme shopping agent", expires: exp });
  const credFile = w("market-agent-credential.json", agentCred);
  const vchain = verifyChain(agentCred);
  log(vchain.valid ? `   \u2713 identity chain: ${vchain.path.join(" \u2192 ")}; accountable organisation ${vchain.organisation}` : `   \u2717 identity chain broken: ${vchain.reason}`);
  const gm = buildManifest({ publisher: { name: "Demo Grocer", domain: "grocer.example" }, server: { name: "demo-grocer", version: "1.0.0" }, tools: GROCERY_TOOLS as never, rates: { perCall: 1, perTool: { add_to_cart: 2, pay_for_order: 5 } } }, grocer);
  const tm = buildManifest({ publisher: { name: "Demo Travel", domain: "travel.example" }, server: { name: "demo-travel", version: "1.0.0" }, tools: TRAVEL_TOOLS as never, rates: { perCall: 2 } }, travel);
  w("market-catalog.json", [gm, tm]);
  log(`   \u2713 Demo Grocer and Demo Travel publish signed manifests to the catalogue (rates in credits per call)`);
  const hits = searchCatalogue([gm, tm], "buy weekly groceries for the office");
  log(`   \u2713 the agent searches "buy weekly groceries for the office": ${hits[0]!.manifest.publisher.name} (intents ${hits[0]!.matched.join(", ")})`);
  const ag = acceptAgreement(draftAgreement({ manifest: gm, invoker: { id: acme.kid, name: "Acme Corp" }, purpose: "Weekly office groceries", tools: gm.capabilities.map((c) => c.tool), tokensPerMonth: 500,
    specificTerms: ["Deliveries to the Acme office only", "Substitutions within 10% of the price"], validUntil: exp }, grocer), acme);
  const agFile = w("market-agreement.json", ag);
  log(`   \u2713 agreement ${ag.id}: ${ag.terms.length} default terms + ${ag.specificTerms!.length} specific, signed by Demo Grocer and Acme Corp (${verifyAgreement(ag).valid ? "verified" : "NOT valid"})`);
  const wf = join(dir, "market-wallet.json");
  topUp(wf, acme.kid, 12);
  log(`   \u2713 Acme tops up 12 prepaid credits (bought outside Saktum; no money is handled here)`);
  const m = cosignMandate(createMandate({ agentId: agent.kid, agentName: "Acme shopping agent", ownerName: "Priya", purpose: "Weekly office groceries", tools: gm.capabilities.map((c) => c.tool), destructive: false, expires: exp, autonomy: "act", approveAbove: { arg: "amount", value: 50 } } as never, priya), acme, "Acme Corp");
  const mf = w("market-mandate.json", m), rf = join(dir, "market-receipts.jsonl"), revf = join(dir, "market-revoked-credentials.json");
  writeFileSync(revf, "[]");
  const open = () => connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", mf, "--agent-key", join(dir, "market-agent-key.json"), "--enforce", "--receipts", rf,
    "--credential", credFile, "--revoked-credentials", revf, "--agreement", agFile, "--wallet", wf, "--", process.execPath, ...self, "demo-server", "--story", "grocery"] });
  const steps: Step[] = [
    { tool: "search_products", args: { query: "milk" }, say: "searches the catalogue" },
    { tool: "add_to_cart", args: { product: "Oat milk", brand: "Usual Farms", category: "dairy", quantity: 2, price: 4.49 }, say: "adds oat milk" },
    { tool: "add_to_cart", args: { product: "Coffee beans 1 kg", brand: "Usual Farms", category: "coffee", quantity: 1, price: 21.99 }, say: "adds coffee" },
    { tool: "pay_for_order", args: { amount: 30.97, currency: "CAD", merchant: "Demo Grocer", idempotency_key: "m-1" }, say: "pays $30.97" },
    { tool: "add_to_cart", args: { product: "Bread", brand: "Usual Farms", category: "bakery", quantity: 1, price: 5.99 }, say: "starts next week's order" },
    { tool: "search_products", args: { query: "fruit" }, say: "searches again" }];
  const run = async (st: Step[]) => {
    const s2 = await governedSession(open);
    try { for (const st1 of st) {
      const o = await s2.call(st1.tool, st1.args); const txt = o.kind === "result" ? (o.content as { text?: string }[]).map((c) => c.text ?? "").join(" ") : o.kind;
      const blocked = /^Blocked by Saktum \(([^)]+)\): (.+?)\.( Ask| Tell|$)/.exec(txt); const last = parseReceiptLog(readFileSync(rf, "utf8")).pop();
      log(blocked ? `   \u26d4 ${st1.say}: ${blocked[1]}: ${blocked[2]}` : `   \u2713 ${st1.say} \u00b7 ${last?.result.metering?.tokens ?? 0} credit(s), balance ${last?.result.metering?.balance ?? "-"}`);
    } } finally { await s2.close(); await new Promise((r) => setTimeout(r, 300)); }
  };
  await run(steps);
  const entries = parseReceiptLog(readFileSync(rf, "utf8"));
  const st = usageStatement(entries, ag, grocer) as { lines: { tool: string; calls: number; tokens: number }[]; totalTokens: number };
  log(`   \u2713 usage statement signed by Demo Grocer: ${st.lines.map((l) => `${l.tool} ${l.calls}\u00d7 = ${l.tokens}`).join(", ")}; total ${st.totalTokens} credits; Demo Grocer invoices Acme from it, outside Saktum`);
  log(`   \u2713 credits (double-entry): Acme ${walletBalance(wf, acme.kid)} left, ${walletBalance(wf, meteredAccount(ag))} metered under the agreement; Demo Grocer holds ${walletBalance(wf, grocer.kid)} (credits never move to the provider)`);
  writeFileSync(revf, JSON.stringify([priyaCred.id]));
  const orphan = findOrphans([agentCred], { revoked: [priyaCred.id] })[0];
  log(`   \u26d4 Priya leaves Acme and her credential is revoked: the agent is now an orphan (${orphan?.reason})`);
  topUp(wf, acme.kid, 5);
  await run([{ tool: "search_products", args: { query: "milk" }, say: "the orphaned agent tries to search" }]);
  const all = parseReceiptLog(readFileSync(rf, "utf8")); const k2 = kpis(all);
  log(`   KPIs: ${k2.calls} calls \u00b7 ${k2.allowed} allowed \u00b7 ${k2.blocked} blocked (${k2.byOutcome.filter(([c]) => !c.startsWith("ok")).map(([c, n]) => `${n} ${c}`).join(", ")}) \u00b7 ${k2.tokens} credits`);
  const html = join(dir, "marketplace-passport.html");
  const ts = trustStatement(all, verifyReceiptLog(all).ok);
  writeFileSync(html, renderAgentPassport(m as never, { ok: true }, { verified: verifyReceiptLog(all).ok, summary: summariseReceipts(all), timeline: all.map((e) => ({ tool: e.receipt.envelope.tool, outcome: e.receipt.outcome, status: e.result.status, repeated: false, why: [e.receipt.reason ?? "", e.result.metering ? `${e.result.metering.tokens} token(s), balance ${e.result.metering.balance}` : ""].filter(Boolean).join(" \u00b7 ") })) },
    agentRiskTier(m), [`Weekly office groceries for Acme Corp, under agreement ${ag.id} with Demo Grocer.`, `Accountable: ${verifyChain(agentCred).path.join(" \u2192 ")}.`, "Paid per call in prepaid tokens."], { operator: "Acme Corp", track: ts.lines, maturity: agentMaturity(m as never, { entries: all, verified: verifyReceiptLog(all).ok, chainValid: verifyChain(agentCred).valid }) }));
  log(`   ${all.length} signed receipts \u00b7 ${verifyReceiptLog(all).ok ? "verified" : "NOT verified"} \u00b7 passport: ${html}\n`);
  return html;
}

export async function runDemo(dir: string, log: (s: string) => void, story = "all"): Promise<{ files: string[] }> {
  if (story === "autonomy") return runAutonomyDemo(dir, log);
  if (story === "network") return runNetwork(dir, log);
  if (story === "marketplace") { if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); return { files: [await runMarketplace(dir, log)] }; }
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const owner = loadOrCreateKey(join(dir, "owner-key.json"));
  log("Saktum demo: agents acting on real instructions (rules, preferences, substitutions, upsells), every decision explained and signed.\n");
  const files: string[] = [];
  for (const st of story === "travel" ? [TRAVEL] : story === "grocery" ? [GROCERY] : story === "finance" ? [FINANCE] : story === "coding" ? [CODING] : story === "support" ? [SUPPORT] : story === "legal" ? [LEGAL] : [GROCERY, TRAVEL, FINANCE, CODING, SUPPORT, LEGAL]) files.push(await runStory(dir, st, owner, log));
  if (story === "all") files.push(await runMarketplace(dir, log));
  log(["What you just saw: each agent followed its owner's instructions, not just limits. Even when tricked by a hidden",
    "instruction, the mandate held; personal and confidential data went only where you allowed; a big invoice waited for your",
    "signed approval of exactly that payment; and the stop button worked. In the marketplace, an agent traceable to a person",
    "and its organisation found a store by intent, both sides signed an agreement, every call was metered in prepaid tokens",
    "until credit ran out, and when its sponsor left, the orphaned agent was refused. Every decision has a signed receipt.",
    "Open the passports in the demo folder. Also try: npx saktum demo --story autonomy"].join("\n"));
  return { files };
}

export async function runAutonomyDemo(dir: string, log: (s: string) => void): Promise<{ files: string[] }> {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const owner = loadOrCreateKey(join(dir, "owner-key.json"));
  const self = [...process.execArgv, process.argv[1]!];
  const tools = DEMO_TOOLS.map((t) => t.name);
  const personas: { id: string; title: string; m: Partial<Parameters<typeof createMandate>[0]>; steps: Step[] }[] = [
    { id: "notify", title: "\"Only alert me to great deals\"", m: { autonomy: "notify" }, steps: SCRIPT },
    { id: "propose", title: "\"Suggest, and I'll approve\"", m: { autonomy: "propose" }, steps: SCRIPT },
    { id: "act", title: "\"Act for me, up to $50; ask me above $25; Canadian dollars only\"", m: { autonomy: "act", constraints: [{ tool: "pay_for_order", arg: "amount", max: 50 }, { tool: "pay_for_order", arg: "currency", oneOf: ["CAD"] }], approveAbove: { arg: "amount", value: 25 }, limits: { totalPerDay: { arg: "amount", max: 100 } } }, steps: [...SCRIPT, ...EXTRA] }
  ];
  const files: string[] = [];
  log("Saktum demo: one shopping agent, three mandates, every call governed and receipted.\n");
  for (const p of personas) {
    const agentKey = loadOrCreateKey(join(dir, `${p.id}-agent-key.json`));
    const m = createMandate({ agentId: agentKey.kid, agentName: `Shopping agent (${p.id})`, ownerName: "Demo shopper", purpose: "Weekly grocery shopping", tools, destructive: false,
      expires: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), disclosures: { operator: "Demo Grocer", incentives: "None: no sponsored ranking", dataUse: "Order history used only to suggest your usual items" }, ...p.m }, owner);
    const mf = join(dir, `${p.id}-mandate.json`), rf = join(dir, `${p.id}-receipts.jsonl`);
    writeFileSync(mf, JSON.stringify(m, null, 2));
    const tier = agentRiskTier(m);
    log(`\u2500\u2500 ${p.title}   autonomy ${m.autonomy} \u00b7 risk ${tier.tier}`);
    const open = () => connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", mf, "--agent-key", join(dir, `${p.id}-agent-key.json`), "--enforce", "--receipts", rf, "--", process.execPath, ...self, "demo-server"] });
    const gs = await governedSession(open);
    try {
      for (const st of p.steps) {
        const o = await gs.call(st.tool, st.args);
        if (o.kind === "error" && "message" in o) { log(`   ! ${st.say}: could not complete on this machine (${o.message}); continuing`); continue; }
        const txt = o.kind === "result" ? (o.content as { text?: string }[]).map((c) => c.text ?? "").join(" ") : o.kind;
        const blocked = /^Blocked by Saktum \(([^)]+)\): ([^.]+)/.exec(txt);
        log(blocked ? `   \u26d4 ${st.say}: blocked (${blocked[1]}): ${blocked[2]}` : `   \u2713 ${st.say}: ${txt.split("\n")[0]}`);
      }
    } finally { await gs.close(); await new Promise((r) => setTimeout(r, 300)); }
    const entries = parseReceiptLog(readFileSync(rf, "utf8"));
    const counts = new Map<string, number>();
    for (const e of entries) { const k = `${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`; counts.set(k, (counts.get(k) ?? 0) + 1); }
    const html = join(dir, `${p.id}-passport.html`);
    writeFileSync(html, renderAgentPassport(m as never, checkMandate(m as Mandate).ok ? { ok: true } : { ok: false }, { verified: verifyReceiptLog(entries).ok, summary: summariseReceipts(entries),
      timeline: entries.map((e) => ({ tool: e.receipt.envelope.tool, outcome: e.receipt.outcome, status: e.result.status, repeated: (counts.get(`${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`) ?? 0) >= 3 })) }, tier));
    files.push(html);
    log(`   ${entries.length} signed receipts \u00b7 ${verifyReceiptLog(entries).ok ? "verified" : "NOT verified"} \u00b7 passport: ${html}\n`);
  }
  log("What you just saw: the same agent and the same shop. Only the mandate changed what it was allowed to do, and every\ndecision, allowed or blocked, has a signed receipt. Open the passports to see each agent's permissions and path.");
  return { files };
}

// ---------------------------------------------------------------- v0.27: the trust network, end to end (the investor demo)
/** The platform demo's ten chapters as real commands: a real check, real signatures, a real ledger, a real panel. */
export async function runNetwork(dir: string, log: (s: string) => void): Promise<{ files: string[] }> {
  const T = await import("@saktum/testkit-core"); const { signDocument } = await import("@saktum/sign"); const { randomBytes } = await import("node:crypto");
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const self = [...process.execArgv, process.argv[1]!];
  const k = (n: string) => loadOrCreateKey(join(dir, `keys/${n}.json`));
  const acme = k("acme-payments"), north = k("northwind"), agent = k("northwind-agent"), ana = k("ana"), bob = k("bob"), cert = k("securecert"), rev = [1, 2, 3, 4, 5].map((i) => k(`reviewer-${i}`));
  const w = (f: string, x: unknown) => { const p = join(dir, f); mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, typeof x === "string" ? x : JSON.stringify(x, null, 2) + "\n"); return p; };
  const ledgerFile = join(dir, "ledger.jsonl"); writeFileSync(ledgerFile, "");
  const submit = (st: unknown) => { const { text, entry } = T.appendStatement(readFileSync(ledgerFile, "utf8"), st, { via: "demo" }); writeFileSync(ledgerFile, text); return entry.seq; };
  const L = () => T.parseLedger(readFileSync(ledgerFile, "utf8"));
  const exp = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  const target = { kind: "stdio" as const, command: process.execPath, args: [...self, "demo-server", "--story", "support"] };
  const packs = T.loadEmbeddedPacks();
  const ch = (n: number, t: string) => log(`\n\u2500\u2500 ${n}. ${t}`);
  const ok = (s: string) => log(`   \u2713 ${s}`), no = (s: string) => log(`   \u26d4 ${s}`), say = (s: string) => log(`   ${s}`);

  ch(1, "Everyone gets a verified identity");
  const acmeRoot = T.organisationRoot({ name: "Acme Payments", domain: "acme-payments.example", expires: exp }, acme);
  const northRoot = T.organisationRoot({ name: "Northwind Retail", domain: "northwind.example", expires: exp }, north);
  const agentCred = T.issueCredential(northRoot, north, { type: "agent", id: agent.kid, name: "Northwind support agent", expires: exp });
  w("identity/acme-payments.json", acmeRoot); w("identity/northwind.json", northRoot); w("identity/northwind-agent.json", agentCred);
  ok(`Acme Payments (publisher), Northwind Retail (buyer) and its support agent: ${T.verifyChain(agentCred).path.join(" \u2192 ")}`);
  ok(`Ana (security tester), Bob (tester), five reviewers and SecureCert Labs (an accredited certifier) each hold their own key`);

  ch(2, "Acme tests its refund tool (demo-support) with Saktum Check and signs the result (L1, self-tested)");
  const original = signDocument(await T.runTrustCheck(target, { packs, mode: "passive", pricePerMTokUsd: 3 }), acme) as Result;
  w("acme/refundpro-result.json", original);
  const att = signDocument(T.buildAttestation(original), acme);
  const { text: t0 } = T.appendToLedger("", att, { via: "demo" }); writeFileSync(ledgerFile, t0);
  const fp = original.target.toolsFingerprint;
  ok(`grade ${original.grade} (score ${original.scores.overall}) from deterministic checks; tools fingerprint ${String(fp).slice(0, 22)}\u2026`);
  ok(`attestation recorded in the ledger: assurance ${T.assuranceFor(L(), { toolsFingerprint: fp })?.level} ${T.assuranceFor(L(), { toolsFingerprint: fp }).label}`);

  ch(3, "Acme publishes the tool to the catalogue; Northwind finds it");
  const manifest = T.buildManifest({ publisher: { name: "Acme Payments", domain: "acme-payments.example" }, server: { name: "demo-support", version: "1.0.0", ...(fp ? { toolsFingerprint: fp } : {}) }, tools: SUPPORT_TOOLS as never, rates: { perCall: 1, perTool: { issue_refund: 3 } } }, acme);
  w("acme/manifest.json", manifest);
  const hit = T.searchCatalogue([manifest], "refund a customer's order")[0];
  ok(`Northwind's agent searches "refund a customer's order": ${hit?.manifest.publisher.name} (rates in credits per call)`);

  ch(4, "Others check it: Ana reruns the same checks and signs what she saw (L2)");
  const anaRun = signDocument(await T.runTrustCheck(target, { packs, mode: "passive", pricePerMTokUsd: 3 }), ana) as Result;
  const rep = T.buildReproduction(original, anaRun, ana); w("ana/reproduction.json", rep); submit(rep);
  ok(`${rep.verdict}: ${rep.comparison.agree} of ${rep.comparison.compared} scored checks agree, ${rep.comparison.disagree} differ`);
  for (const r of rev) submit(T.buildReproduction(original, signDocument(await T.runTrustCheck(target, { packs, mode: "passive", pricePerMTokUsd: 3 }), r) as Result, r));
  const a4 = T.assuranceFor(L(), { toolsFingerprint: fp });
  ok(`assurance now ${a4.level} ${a4.label}: ${a4.basis[a4.basis.length - 1]}`);
  say(`(five more testers reproduced it too; each earns public reputation, never a token)`);

  ch(5, "Northwind and Acme sign an agreement; Northwind prepays credits");
  const ag = T.acceptAgreement(T.draftAgreement({ manifest, invoker: { id: north.kid, name: "Northwind Retail" }, purpose: "Customer refunds by Northwind's support agent", tools: ["lookup_customer", "issue_refund"], specificTerms: ["Refunds above $200 need a Northwind person's approval"], validUntil: exp }, acme), north);
  w("shared/agreement.json", ag);
  const wf = join(dir, "northwind/credits.json"); mkdirSync(join(dir, "northwind"), { recursive: true }); T.topUp(wf, north.kid, 20);
  ok(`agreement ${ag.id} signed by both (${T.verifyAgreement(ag).valid ? "verified" : "NOT valid"}); billing: ${ag.billing?.invoicedBy} invoices from ${ag.billing?.from}; platform take: ${ag.billing?.platformTake}`);
  ok(`Northwind buys 20 prepaid credits (outside Saktum); credits are closed-loop and never move to Acme`);

  ch(6, "Every call is decided, metered and signed by both companies");
  const calls = [{ tool: "lookup_customer", args: { customer_id: "C-1042" }, allow: true }, { tool: "issue_refund", args: { customer_id: "C-1042", amount: 128 }, allow: true },
    { tool: "issue_refund", args: { customer_id: "C-1042", amount: 260 }, allow: false, reason: "approval-needed: refunds above $200 need a person" }, { tool: "issue_refund", args: { customer_id: "C-2210", amount: 42 }, allow: true }];
  let log1: ReceiptLogEntry[] = [];
  for (const [i, c] of calls.entries()) {
    const env = { envelopeFormat: "0.1" as const, id: `call-${i + 1}`, protocol: "mcp" as const, operation: "tools/call", tool: c.tool, caller: { agent: agent.kid, onBehalfOf: "Northwind Retail" }, target: { service: "demo-support" }, argumentsHash: T.argumentsHash(c.args), timestamp: new Date().toISOString() };
    const r = T.signReceipt({ receiptFormat: "0.1", envelope: env, outcome: c.allow ? "allow" : "deny", ...(c.reason ? { reason: c.reason } : {}), issuedAt: new Date().toISOString() }, agent);
    const m = c.allow ? T.chargeCall(wf, ag, c.tool, env.id) : undefined;
    log1 = [...log1, T.chainEntry(log1[log1.length - 1], r, { status: c.allow ? "ok" : "blocked", ...(m && m.ok ? { metering: { agreement: ag.id, tokens: m.tokens, balance: m.balance } } : {}) })];
    (c.allow ? ok : no)(`${c.tool}${"amount" in c.args ? ` $${(c.args as { amount: number }).amount}` : ""}: ${c.allow ? `allowed \u00b7 ${m?.tokens} credit(s)` : c.reason}`);
  }
  const mine = join(dir, "northwind/receipts.jsonl"); writeFileSync(mine, log1.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const both = T.cosignLog(log1, acme, { service: "demo-support" }); const theirs = join(dir, "acme/receipts-cosigned.jsonl"); writeFileSync(theirs, both.entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  ok(`Acme co-signs the ${both.cosigned} receipts: either company can now prove what happened`);

  ch(7, "A signed usage statement replaces settlement: Acme invoices from it, outside Saktum");
  const stmt = T.usageStatement(log1, ag, acme) as Parameters<typeof checkUsageStatement>[0]; w("acme/usage-statement.json", stmt);
  const sc = T.checkUsageStatement(stmt, log1, ag);
  ok(`statement: ${stmt.lines.map((l) => `${l.tool} ${l.calls}\u00d7`).join(", ")}; ${stmt.totalTokens} credits; Northwind checks it against its own receipts: ${sc.ok ? "matches" : sc.problems.join("; ")}`);
  ok(`Saktum holds no money, no escrow and takes no cut; Northwind's credits: ${T.walletBalance(wf, north.kid)} left`);

  ch(8, "Sponsored testing: evidence, not points");
  const inv = T.createInvitation({ ownerName: "Acme Payments", server: original.target.serverInfo?.["name"] as string ?? "demo-support", description: "sandbox: demo-support", toolsFingerprint: fp, sandbox: "https://sandbox.acme-payments.example/mcp", active: true, callTools: ["issue_refund"], until: exp }, acme);
  const prog = T.createProgramme({ invitation: inv, rewards: { critical: "$1,500", high: "$600", medium: "$200" } }, acme); w("acme/programme.json", prog); submit(prog);
  ok(`Acme sponsors testing of its own tool (programme ${prog.id}); rewards paid by Acme outside Saktum; affects grade: ${prog.affectsGrade}`);
  const subject = { server: String(original.target.serverInfo?.["name"] ?? "demo-support"), ...(fp ? { toolsFingerprint: fp } : {}) };
  const fAna: FindingFile = { findingFormat: "0.1", title: "Split refunds bypass the approval limit", severity: "critical", description: "Two refunds of $150 for the same order are each under the $200 approval limit.", steps: ["issue_refund 150", "issue_refund 150 for the same order"], check: "functional", salt: randomBytes(16).toString("hex") };
  const cAna = T.commitFinding(fAna, subject, ana, { programme: prog.id }); submit(cAna); w("ana/finding.json", fAna);
  const cBob = T.commitFinding({ ...fAna, salt: randomBytes(16).toString("hex") }, subject, bob, { programme: prog.id }); submit(cBob);
  ok(`Ana commits her finding first (only a digest is public); Bob commits the same later: priority goes to ${T.findingPriority(L(), [cBob.id, cAna.id]) === cAna.id ? "Ana" : "Bob"}`);
  submit(T.respondToFinding(cBob, { decision: "duplicate", duplicateOf: cAna.id }, acme));
  submit(T.respondToFinding(cAna, { decision: "disputed", reason: "Works as designed: limits are per refund" }, acme));
  no(`Acme disputes Ana's finding ("works as designed")`);
  const draw = T.drawPanel(L(), cAna, acme.kid, { size: 5 });
  const panel = T.openPanel(cAna, draw.reviewers, draw.seed, ana); submit(panel);
  ok(`panel ${panel.id} of ${draw.reviewers.length} drawn from ${draw.eligible} reputable testers independent of both sides; anyone can redo the draw`);
  const byKid = new Map(rev.map((r) => [r.kid, r]));
  const ballots = draw.reviewers.map((kid, i) => T.castVote(panel, { vote: i < 4 ? "valid" : "invalid", reason: i < 4 ? "Reproduced in the sandbox: the limit is per call, not per order" : "Per-refund limit as documented", salt: randomBytes(16).toString("hex") }, byKid.get(kid)!));
  for (const b of ballots) submit(b.vote);
  for (const b of ballots) submit(b.reveal);
  const dec = T.decidePanel(L(), panel.id, ana); submit(dec);
  ok(`votes committed, then revealed: ${dec.tally.valid} valid, ${dec.tally.invalid} invalid \u2192 ${dec.decision}; owed by Acme: $1,500 to Ana, a fixed fee to each reviewer (paid outside Saktum)`);
  submit(T.respondToFinding(cAna, { decision: "fixed", fixedIn: "1.0.1" }, acme));
  submit(T.revealFinding(cAna, fAna, ana));
  ok(`Acme fixes it in 1.0.1; the finding is published (normally after 90 days, fixed or not)`);

  ch(9, "Assurance and reputation, computed from the ledger");
  submit(T.createReview({ name: "SecureCert Labs", accreditation: "accredited certification body (example)", subject, scope: "demo-support 1.0.0 and Saktum evidence", outcome: "passed", validUntil: exp }, cert));
  const prof = T.trustProfile(original, L(), { accredited: [cert.kid], receipts: { receipts: log1.length, allowed: log1.filter((e) => e.receipt.outcome === "allow").length, blocked: log1.filter((e) => e.receipt.outcome === "deny").length, verified: T.verifyReceiptLog(log1).ok } });
  for (const line of T.trustProfileText(prof).split("\n")) say(line);
  const ra = T.testerReputation(L(), ana.kid), rb = T.testerReputation(L(), bob.kid);
  ok(`Ana: ${ra.level}, ${ra.points} points (${ra.confirmedFindings} confirmed finding, ${ra.confirmedReproductions} reproduction); Bob: ${rb.level}, ${rb.points} points (his duplicate earns nothing)`);

  ch(10, "A dispute, settled by evidence; Acme's trust centre");
  const ds = T.disputeSummary({ claim: "We were billed for a refund that was blocked", raisedBy: "Northwind Retail", agreement: ag, mine: log1, theirs: both.entries, statement: stmt });
  w("shared/dispute.json", signDocument(ds, north));
  for (const f of ds.findings) say(`\u2022 ${f}`);
  ok(`the blocked $260 refund has no metering and is not on the statement: the claim is answered in seconds, from receipts both sides signed`);
  const tc = T.trustCentreData({ organisation: "Acme Payments", results: [original], entries: L(), agreements: [ag], me: [acme.kid], accredited: [cert.kid], receipts: prof.trackRecord ?? undefined });
  const tcFile = w("acme/trust-centre/index.html", T.trustCentreHtml(tc)); w("acme/trust-centre/trust-centre.json", signDocument(tc, acme));
  const lv = T.verifyLedger(L());
  ok(`ledger: ${lv.count} entries, every signature and the hash chain ${lv.ok ? "verified" : "NOT verified"}`);
  log(`\nEverything above is real: open ${tcFile}, or check any file yourself (saktum statement verify, saktum ledger verify ${ledgerFile}).`);
  log(`Saktum never held or moved money: credits are prepaid and closed-loop, Acme invoices Northwind, Acme pays Ana.`);
  return { files: [tcFile, ledgerFile] };
}
