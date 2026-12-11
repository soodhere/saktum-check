# Saktum Academy: lessons as data. Each step: t (text), c (command, optional), see (what you should see),
# run: "yes" (automated test runs it), "bg" (runs in the background, e.g. a server), "no" (read-along).
# expect: regex the automated test checks; cap: (name, regex) captures a value for later steps; stdin: input.
# Placeholders in commands: {NAME} is shown to learners as the matching DISPLAY value.
DISPLAY = {"REQ_INSERT": "REQUEST_ID", "REQ_PAY": "REQUEST_ID", "CFO": "CFO_IDENTITY", "TOKEN": "YOUR_TOKEN"}
V = "0.24.0"
WEEKS = [
 ("Week 1", "Discover", "Check the tools before you trust them."),
 ("Week 2", "Govern", "Put rules between agents and their tools."),
 ("Week 3", "Approve and prove", "Keep people in control, and keep evidence anyone can check."),
 ("Week 4", "Run at scale", "Roll out safely, centrally and with your existing systems."),
]
L = []
def lesson(week, slug, title, mins, goal, why, steps, quiz, more=None):
    L.append(dict(week=week, slug=slug, title=title, mins=mins, goal=goal, why=why, steps=steps, quiz=quiz, more=more or []))

lesson(1, "install", "Install Saktum and take a first look", 10,
 "Install Saktum, download the practice kit, and see every feature run once in about a minute.",
 "Everything in this course runs on your own computer. Nothing is sent to Saktum, and the practice kit is a pretend customer database, so you can experiment freely.",
 [dict(t="You need Node.js 20 or later. Install Saktum once, so the saktum command works in any terminal:", c=f"npm install -g saktum@{V}", run="no"),
  dict(t="Check the version:", c="saktum --version", see=f"{V}", run="yes", expect=V.replace(".", r"\.")),
  dict(t="Download the practice kit from this page (the button above), unzip it to a folder such as C:\\saktum-academy (Windows) or ~/saktum-academy (Mac, Linux), and open a terminal there. Every command in the course runs from that folder.", run="no"),
  dict(t="Watch the whole product run once, with made-up agents (about a minute):", c="saktum demo", see="Six everyday agents work through Saktum: a fee waits for approval, a scam is stopped, a payment needs the owner's sign-off, and every decision gets a signed receipt.", run="no")],
 ("What does saktum demo change on your systems?", ["It connects to your MCP clients", "Nothing real: it runs made-up agents and servers", "It uploads a report to Saktum"], 1,
  "The demo uses made-up agents and servers, writes its output to a local saktum-demo folder, and sends nothing anywhere."))

lesson(1, "check", "Check a server before you trust it", 15,
 "Read Saktum's grades for an MCP server, spot a copycat package, and save a report.",
 "An agent is only as safe as the tools it can reach. A check tells you what a server can do, how risky each tool is, and whether it's even the package you think it is.",
 [dict(t="Check the practice server:", c="saktum check -- node demo-server.mjs", see="TRUST A, AGENT READINESS A, and RISK R3: the server can do irreversible things (run_query) and send messages (send_email), so it needs a mandate and approvals.", run="yes", expect=r"TRUST\s+A[\s\S]*RISK\s+R3"),
  dict(t="Read the OWASP MCP Top 10 section at the end. Each line says whether check tested that risk, or where it is handled instead (for example at runtime by the proxy).", run="no"),
  dict(t="Save a report you can share:", c="saktum check --html report.html -- node demo-server.mjs", see="report.html appears in the folder; open it in a browser.", run="yes", expect=r"report\.html|Signed result"),
  dict(t="Now a copycat. This name is one letter off a popular package:", c="saktum check -- npx -y @modelcontextprotocol/server-memroy", see="A warning that it looks like @modelcontextprotocol/server-memory, before anything runs. The error after it is expected: the fake package doesn't exist.", run="yes", expect=r"looks like the popular package"),
  dict(t="Optional: check a real, popular server (downloads it first):", c="saktum check -- npx -y @modelcontextprotocol/server-memory", run="no")],
 ("A check rates the practice server RISK R3. What does that tell you?", ["The server is broken", "Its tools can do irreversible things or send messages, so it should run under a mandate with approvals", "It failed the security checks"], 1,
  "Risk tiers describe what a server's tools can do, not whether it's well built. R3 servers can be excellent; they just need controls around them."))

lesson(1, "draft", "Draft governance from what the tools do", 10,
 "Get a starting set of rules for a server, drafted from what its tools declare and do.",
 "Writing rules from scratch is slow and easy to get wrong. A draft gives you a reviewed starting point, with the evidence for each decision.",
 [dict(t="Draft rules for the practice server:", c="saktum draft -- node demo-server.mjs", see="Drafted governance for 4 tools: 1 can act alone, 3 ask first, plus decisions left for you.", run="yes", expect=r"Drafted governance for 4 tool"),
  dict(t="Open saktum-draft.yaml in an editor. For each tool it shows the action class, the risk, the suggested autonomy, and the evidence behind it. Blanks marked null are decisions for you (an owner, limits, allowed values).", run="no"),
  dict(t="Write the draft to a file of your choice:", c="saktum draft --out draft.yaml -- node demo-server.mjs", run="yes", expect=r"draft\.yaml")],
 ("Why do three of the four tools ask first in the draft?", ["They failed the check", "They change data or send messages, so a person should approve them until you decide otherwise", "Saktum asks first for every tool"], 1,
  "Reads can act alone. Anything that changes data, destroys it or reaches outside asks first in the draft, and you can relax that deliberately."))

lesson(1, "doctor", "When a server won't start, and remote servers", 10,
 "Diagnose a server that won't start, and know how to check remote servers.",
 "Most first-run problems are missing credentials or dependencies. Doctor tells you which, so you don't have to guess.",
 [dict(t="A healthy server:", c="saktum doctor -- node demo-server.mjs", see="The server starts and stays up; MCP handshake OK; 4 tools.", run="yes", expect=r"MCP handshake OK[\s\S]*4 tools"),
  dict(t="A broken one (the file doesn't exist):", c="saktum doctor -- node missing-server.mjs", see="The server exited during start-up, with the likely cause.", run="yes", expect=r"exited during start-up"),
  dict(t="Credentials go in explicitly, never from your own environment: add --env NAME=value (repeatable). Remote servers take a URL instead of a command, with headers if needed:", c="saktum check https://example.com/mcp --header \"Authorization: Bearer YOUR_TOKEN\"", run="no"),
  dict(t="To see every MCP server your own clients load (Claude Desktop, Claude Code, Cursor, VS Code) and what they cost in context:", c="saktum scan-config", see="It asks before starting any server.", run="no")],
 ("A server needs an API key. How do you give it one?", ["Saktum reads it from your environment automatically", "Pass it explicitly with --env NAME=value", "Put it in the MCP server's name"], 1,
  "Saktum never passes your own environment to a server. You decide exactly which values it gets."))

lesson(2, "setup", "Your first governed agent, in one command", 15,
 "Govern an agent with saktum setup, and see the difference it makes.",
 "This is the core idea of Saktum: the same agent, the same instructions, but every action now goes through rules, and risky ones wait for a person. No code changes.",
 [dict(t="First, an unprotected agent. It reads, adds a note, then drops the customers table:", c="node agent.mjs", see="Three ✓ lines. The last is 'Done: DROP TABLE customers'. Nobody was asked.", run="yes", expect=r"Done: DROP TABLE customers"),
  dict(t="Govern it. Saktum finds the server in client.json, inspects its tools, asks one question (press Enter for the recommended answer), and rewires the configuration with a backup:", c="saktum setup --config client.json --dir agent --agent-name support-bot", see="customer-db is now governed by Saktum, with the folder holding keys, the mandate and receipts.", run="yes", stdin="\n\n\n", expect=r"now governed by Saktum"),
  dict(t="Run the same agent again:", c="node agent.mjs", see="The read still works. The note and the DROP TABLE now show ⏸ Waiting for a person's approval.", run="yes", expect=r"Read: list the tables\s+customers[\s\S]*Waiting for a person's approval[\s\S]*Waiting for a person's approval"),
  dict(t="Open client.json: the server now starts through saktum proxy. The original is in client.json.saktum-backup-…, and saktum setup --undo client.json would restore it. (Don't undo now; the next lessons use this agent.)", run="no")],
 ("What changed in the agent's code when you ran setup?", ["The agent was rewritten to call Saktum", "Nothing: setup changed the client configuration so the server starts behind Saktum", "Saktum replaced the MCP server"], 1,
  "Saktum sits between the agent and its tools. Only the configuration that starts the server changes, and setup keeps a backup."))

lesson(2, "mandates", "Mandates: the rules for one agent", 15,
 "Create a mandate by hand and see how it decides each call.",
 "A mandate is a signed document saying which tools an agent may use, until when, and who is accountable. setup writes one for you; writing one yourself shows how it works.",
 [dict(t="Create an agent called analyst. You sign the mandate with your key; the agent gets its own key. --autonomy act lets it work alone within the mandate (the default, propose, asks a person before every change, which is what setup chose in lesson 5):", c="saktum agent create --name analyst --owner-name \"Your Name\" --allow-tool list_tables --allow-tool read_customer --allow-tool run_query --allow-tool send_email --autonomy act --expires 2027-12-31 --key manual/owner-key.json --agent-key manual/agent-key.json --out manual/mandate.json", see="Agent analyst with its identity, and a mandate signed by you.", run="yes", expect=r"Agent analyst: did:key"),
  dict(t="client-manual.json starts the server behind saktum proxy with this mandate. Call two tools in one session:", c="node call.mjs --client client-manual.json list_tables + run_query \"query=INSERT INTO notes VALUES (7, 'Called back')\"", see="list_tables ✓. run_query ⛔ refused: it's a destructive tool and the mandate doesn't allow destructive actions.", run="yes", expect=r"customers, orders, notes[\s\S]*Refused by Saktum \(destructive"),
  dict(t="Re-create the mandate, this time allowing destructive tools:", c="saktum agent create --name analyst --owner-name \"Your Name\" --allow-tool list_tables --allow-tool read_customer --allow-tool run_query --allow-tool send_email --allow-destructive --autonomy act --expires 2027-12-31 --key manual/owner-key.json --agent-key manual/agent-key.json --out manual/mandate.json", run="yes", expect=r"Agent analyst"),
  dict(t="Try again, plus a DROP TABLE and a tool the mandate never mentions:", c="node call.mjs --client client-manual.json run_query \"query=INSERT INTO notes VALUES (7, 'Called back')\" + run_query \"query=DROP TABLE customers\" + delete_everything", see="The INSERT ✓. The DROP TABLE ✓ too: the mandate allows destructive actions, full stop. delete_everything ⛔ not in the mandate.", run="yes", expect=r"Done: INSERT[\s\S]*Done: DROP TABLE customers[\s\S]*Refused by Saktum \(not-in-mandate"),
  dict(t="That DROP TABLE is the lesson: a mandate is coarse. The next lesson adds precise rules on top.", run="no")],
 ("The mandate allowed destructive tools. Why did DROP TABLE run?", ["A bug in Saktum", "The mandate allows or refuses whole tools; it needs a precise rule to stop one specific statement", "The agent bypassed Saktum"], 1,
  "Mandates decide which tools and how much autonomy. Precise rules such as 'never DROP' belong in policies, the subject of the next lesson."))

lesson(2, "rules", "Precise rules: Cedar policies and toxic flows", 15,
 "Stop one specific statement with a Cedar policy, and require approval when private data might leave.",
 "Real risks are specific: 'never drop a table', 'don't email customer data without a person checking'. Policies express exactly that.",
 [dict(t="Open policies.cedar. It permits everything, then forbids any run_query whose query starts with DROP. In Cedar, a matching forbid always wins.", run="no"),
  dict(t="client-rules.json adds these policies (and the flows below) to the same agent:", c="node call.mjs --client client-rules.json run_query \"query=DROP TABLE customers\" + run_query \"query=DELETE FROM notes WHERE id = 3\"", see="DROP TABLE ⛔ refused (cedar-forbid). The DELETE with a WHERE clause ✓.", run="yes", expect=r"Refused by Saktum \(cedar-forbid[\s\S]*Done: DELETE FROM notes"),
  dict(t="Open flows.json: after an agent reads a customer's private details in a session, sending email needs a person's approval. First, email on its own:", c="node call.mjs --client client-rules.json send_email to=partner@example.com \"text=Meeting at 3\"", see="✓ Email sent: nothing private was read in this session.", run="yes", expect=r"Email sent to partner@example.com"),
  dict(t="Now read a customer first, then email, in one session:", c="node call.mjs --client client-rules.json read_customer id=7 + send_email to=partner@example.com \"text=Here are the details\"", see="read_customer ✓ shows the private details. send_email ⏸ waits for a person: this is the read-private-data-then-send-it-out risk, caught as it happens.", run="yes", expect=r"Dana Lee[\s\S]*Waiting for a person's approval")],
 ("Why did the same send_email succeed once and wait the second time?", ["Saktum randomly samples calls", "Toxic-flow rules look at what happened earlier in the session: private data was read first", "The email address changed"], 1,
  "Some risks only exist in combination. Toxic-flow rules watch the session, not just the single call."))

lesson(2, "stop", "Stopping a misbehaving agent, and restarting it", 15,
 "Watch the circuit breaker stop an agent, then restart it with a signed reinstatement.",
 "Every system needs a stop button that works, and a restart that's deliberate. Saktum's stop survives restarts; only a signed reinstatement, naming the person who approved it, brings the agent back.",
 [dict(t="client-breaker.json trips after two refusals in a row. Make the agent try a forbidden tool twice, then something harmless:", c="node call.mjs --client client-breaker.json delete_everything + delete_everything + list_tables", see="Two ⛔ not-in-mandate, then the harmless call is refused too: the breaker stopped (revoked) the agent.", run="yes", expect=r"not-in-mandate[\s\S]*not-in-mandate[\s\S]*Refused by Saktum \((circuit-open|revoked)"),
  dict(t="The stop sticks, even in a new session:", c="node call.mjs --client client-manual.json list_tables", see="⛔ revoked.", run="yes", expect=r"Refused by Saktum \(revoked"),
  dict(t="Restart it deliberately: signed by the owner, naming who approved it and why:", c="saktum agent reinstate manual/mandate.json --approver \"Your Name\" --evidence \"Breaker tested in Saktum Academy\" --key manual/owner-key.json", see="Reinstated analyst, approved by you, with the evidence.", run="yes", expect=r"Reinstated analyst"),
  dict(t="Back to work:", c="node call.mjs --client client-manual.json list_tables", see="✓ customers, orders, notes.", run="yes", expect=r"customers, orders, notes"),
  dict(t="You can also stop an agent yourself at any time: saktum agent revoke manual/mandate.json --reason \"...\" --key manual/owner-key.json. Automatic quarantine (proxy --quarantine 0.5,10) does the same when too many calls are refused.", run="no")],
 ("After the breaker trips, what brings the agent back?", ["Restarting the terminal", "Waiting an hour", "A signed reinstatement by the owner or operator, naming the approver and evidence"], 2,
  "Restarts are deliberate and recorded, so a stopped agent can't quietly come back."))

lesson(3, "approve", "Approvals and the console", 15,
 "Approve exactly one risky action, and leave a destructive one waiting.",
 "Good oversight asks a person about one specific action, rarely, and shows exactly what they're approving.",
 [dict(t="Run the governed agent from lesson 5 again:", c="node agent.mjs", see="The note and the DROP TABLE wait for approval.", run="yes", expect=r"Waiting for a person's approval[\s\S]*Waiting for a person's approval"),
  dict(t="Open the console in a second terminal (same folder), then Ctrl+click the link it prints:", c="saktum console --receipts agent/receipts.jsonl --approvals agent/approvals.json --mandate agent/agent-mandate.json --key agent/owner-key.json", see="Two pending approvals, each showing exactly what the agent wants to run, and why it needs you. Click Approve on the INSERT row only. Leave the DROP TABLE.", run="no"),
  dict(t="Prefer the terminal? List the pending approvals and approve by id instead:", c="saktum approvals list --approvals agent/approvals.json", run="yes", expect=r"apr_", cap=("REQ_INSERT", r"(apr_[a-f0-9]+)[^\n]*INSERT")),
  dict(t="Approve the INSERT (replace REQUEST_ID with its id from the list):", c="saktum agent approve {REQ_INSERT} --mandate agent/agent-mandate.json --key agent/owner-key.json --approvals agent/approvals.json", run="yes", expect=r"(?i)approved"),
  dict(t="Run the agent again:", c="node agent.mjs", see="The note ✓ goes through. The DROP TABLE still ⏸ waits: nothing destructive happens without a person.", run="yes", expect=r"Done: INSERT[\s\S]*DROP TABLE customers\s+Waiting for a person's approval")],
 ("You approved the INSERT. Can the agent now run any query?", ["Yes, the agent is approved", "No: the approval covers exactly that one action, once", "Only for an hour"], 1,
  "Approvals are for one exact action, used once and time-limited, so approving one thing never approves another."))

lesson(3, "two-people", "Two-person approval, and approvals in Slack", 15,
 "Require two named people to approve a high-risk action.",
 "Many organisations already require two signatures for large payments. Agents should meet the same bar.",
 [dict(t="Create a second approver (the CFO) and see their identity:", c="node whoami.mjs quorum/cfo-key.json", see="A new key and its identity, did:key:z…", run="yes", cap=("CFO", r"(did:key:z[1-9A-HJ-NP-Za-km-z]+)"), expect=r"did:key:z"),
  dict(t="Create a payments agent that needs two approvers (you and the CFO) for anything that changes data. Replace CFO_IDENTITY with the identity above:", c="saktum agent create --name payments-bot --owner-name \"Your Name\" --allow-tool run_query --allow-destructive --autonomy propose --quorum {CFO} --quorum-min 2 --expires 2027-12-31 --key quorum/owner-key.json --agent-key quorum/agent-key.json --out quorum/mandate.json", run="yes", expect=r"Agent payments-bot"),
  dict(t="The agent tries to pay an invoice:", c="node call.mjs --client client-quorum.json run_query \"query=UPDATE invoices SET status = 'paid' WHERE id = 42\"", see="⏸ Waiting for approval, with a request id.", run="yes", expect=r"Waiting for a person's approval", cap=("REQ_PAY", r"request (apr_[a-f0-9]+)")),
  dict(t="You approve (replace REQUEST_ID):", c="saktum agent approve {REQ_PAY} --mandate quorum/mandate.json --key quorum/owner-key.json --approvals quorum/approvals.json", run="yes", expect=r"(?i)approved"),
  dict(t="See where it stands (with --mandate, the list knows two people must approve):", c="saktum approvals list --approvals quorum/approvals.json --mandate quorum/mandate.json", see="The request, with 'approved so far by Your Name'.", run="yes", expect=r"approved so far by"),
  dict(t="Try again: one approval isn't enough.", c="node call.mjs --client client-quorum.json run_query \"query=UPDATE invoices SET status = 'paid' WHERE id = 42\"", see="Still ⏸ waiting.", run="yes", expect=r"Waiting for a person's approval"),
  dict(t="The CFO approves too:", c="saktum agent approve {REQ_PAY} --mandate quorum/mandate.json --key quorum/cfo-key.json --approvals quorum/approvals.json", run="yes", expect=r"(?i)approved"),
  dict(t="Now it goes through:", c="node call.mjs --client client-quorum.json run_query \"query=UPDATE invoices SET status = 'paid' WHERE id = 42\"", see="✓ Done.", run="yes", expect=r"Done: UPDATE invoices"),
  dict(t="To get approval requests in Slack, add --notify-webhook with a Slack incoming-webhook URL to the proxy command; each request arrives with the exact action. Teams and email work through your own workflow or relay.", run="no")],
 ("Two approvals are required. What if you approve twice with your own key?", ["It counts as two", "It counts once: the two approvals must come from distinct named people", "Saktum rejects your key"], 1,
  "Two-person approval counts distinct approvers, so one person can't satisfy it alone."))

lesson(3, "receipts", "Receipts and honest verification", 15,
 "Verify an agent's signed receipts, and understand the four outcomes.",
 "Evidence only matters if others can check it. Saktum's verification says plainly what it can and can't establish.",
 [dict(t="Verify the governed agent's receipts:", c="saktum receipts verify agent/receipts.jsonl", see="Every signature valid, chain intact, and Outcome: INCOMPLETE: intact and validly signed, but you haven't said which keys you trust.", run="yes", expect=r"Outcome: INCOMPLETE"),
  dict(t="Say which key you trust (here, the agent's own, read from its first receipt):", c="node make-trust.mjs", run="yes", expect=r"trust\.json"),
  dict(t="Verify again with that trust:", c="saktum receipts verify agent/receipts.jsonl --trust trust.json", see="Outcome: VERIFIED: intact, and every signer is a key you trust.", run="yes", expect=r"Outcome: VERIFIED"),
  dict(t="The four outcomes: VERIFIED (intact, trusted signer), INCOMPLETE (intact, no trusted keys given), UNVERIFIABLE (signed by a key you don't trust), TAMPERED (something changed after signing). Try editing one character in agent/receipts.jsonl in a copy of the file and verifying the copy: it says TAMPERED.", run="no"),
  dict(t="Anyone can verify in a browser too, with nothing uploaded: open saktum.vercel.app/verify and paste the contents of agent/receipts.jsonl.", run="no")],
 ("Why does verification say INCOMPLETE without --trust?", ["The receipts are damaged", "A valid signature only proves 'signed by this key'; who that key belongs to needs keys you trust", "INCOMPLETE means some calls failed"], 1,
  "Honest verification separates 'not changed' from 'signed by someone you trust'."))

lesson(3, "evidence", "Evidence others can use: TRACE, OWASP and auditors", 15,
 "Produce evidence in standard formats, for auditors and partners.",
 "Different audiences need the same facts in different forms: a standard record, a framework mapping, a spreadsheet.",
 [dict(t="Export the session as a TRACE record, the Linux Foundation's format for agent evidence:", c="saktum receipts trace-record agent/receipts.jsonl --mandate agent/agent-mandate.json --model anthropic/claude-sonnet --key agent/owner-key.json", see="A TRACE Level 0 (software-signed) record in session.trace.json.", run="yes", expect=r"TRACE Level 0"),
  dict(t="See how Saktum maps to the OWASP Top 10 for Agentic Applications, honestly scored:", c="saktum evidence --framework owasp-asi", see="Each risk, covered or partly covered, with the evidence and the commands behind it.", run="yes", expect=r"(?i)agentic"),
  dict(t="Build an evidence package for an auditor:", c="saktum evidence --package evidence --receipts agent/receipts.jsonl", see="An evidence folder with an index page saying what it proves and what it doesn't.", run="yes", expect=r"(?i)evidence package"),
  dict(t="A spreadsheet for auditors (each row carries its hash, so it matches the signed log):", c="saktum receipts csv agent/receipts.jsonl --out receipts.csv", run="yes", expect=r"receipts written"),
  dict(t="The agent's trust score, from its track record:", c="saktum agent score agent/receipts.jsonl", run="yes", expect=r"Trust score \d+"),
  dict(t="Anchor a checkpoint, so even you can't rewrite this history unnoticed, then check it:", c="saktum receipts anchor agent/receipts.jsonl --ledger ledger.jsonl --key agent/owner-key.json", run="yes", expect=r"Anchored checkpoint"),
  dict(t="", c="saktum receipts verify agent/receipts.jsonl --anchor ledger.jsonl", see="Anchored: a checkpoint matches this log's history.", run="yes", expect=r"Anchored: a checkpoint")],
 ("What does a TRACE Level 0 record prove?", ["Where the software ran", "What was recorded, and that it hasn't changed since; not where it ran", "That the agent made good decisions"], 1,
  "Level 0 is software-signed. Countersignatures and, later, secure hardware strengthen it further."))

lesson(4, "least-privilege", "Least privilege, learned from real use", 15,
 "Tighten a mandate to the tools an agent actually used, and preview the change safely.",
 "Agents are usually given more access than they need. Real usage shows what to keep; simulation shows what a change would break before you make it.",
 [dict(t="Learn from the governed agent's history, and sign a tighter mandate:", c="saktum policy learn --receipts agent/receipts.jsonl --mandate agent/agent-mandate.json --key agent/owner-key.json --out agent-mandate.learned.json", see="The tools actually used, and the unused ones removed (read_customer, send_email).", run="yes", expect=r"Removed 2 unused tool"),
  dict(t="Preview its effect on past activity before switching:", c="saktum policy simulate --receipts agent/receipts.jsonl --mandate agent-mandate.learned.json", see="How many past calls would be unchanged, newly blocked, need approval or newly allowed, plus a note on what can't be replayed.", run="yes", expect=r"Replayed \d+ calls"),
  dict(t="Simulation replays tools, autonomy and Cedar rules. It can't replay argument limits, because receipts store digests of arguments, not the values, by design.", run="no")],
 ("Why can't simulation replay argument-level rules?", ["It's a bug", "Receipts keep digests of arguments, not the values, to protect privacy", "Arguments are encrypted with your key"], 1,
  "Receipts never store argument values, so a simulation is honest about what it can't check."))

lesson(4, "gateway", "The gateway: governing many agents centrally", 20,
 "Run one governed endpoint for many agents, each with its own token, rules and receipts.",
 "On one laptop, a proxy per agent is fine. For a team, a single gateway is easier to run and to audit.",
 [dict(t="Register the governed agent with the gateway. The token is shown once; only its hash is stored:", c="saktum gateway add-agent --config gateway.json --name support-bot --mandate agent/agent-mandate.json --agent-key agent/agent-key.json", see="A token starting sgw_. Copy it.", run="yes", expect=r"sgw_", cap=("TOKEN", r"(sgw_[A-Za-z0-9_-]+)")),
  dict(t="Start the gateway in a second terminal (same folder) and leave it running:", c="saktum gateway serve --config gateway.json", see="Saktum gateway on http://127.0.0.1:4320/mcp/<server>.", run="bg", expect=r"Saktum gateway on"),
  dict(t="Call it with your token (replace YOUR_TOKEN):", c="node gateway-call.mjs {TOKEN} customer-db list_tables", see="HTTP 200: customers, orders, notes.", run="yes", expect=r"HTTP 200: customers, orders, notes"),
  dict(t="The same rules apply through the gateway:", c="node gateway-call.mjs {TOKEN} customer-db run_query \"query=DROP TABLE customers\"", see="HTTP 200 with Blocked by Saktum (approval-needed).", run="yes", expect=r"approval-needed"),
  dict(t="Without a token:", c="node gateway-call.mjs none customer-db list_tables", see="HTTP 401: a valid agent token is required.", run="yes", expect=r"HTTP 401"),
  dict(t="Receipts for this agent are in gateway-data/support-bot.jsonl. Stop the gateway with Ctrl+C. MCP clients connect to http://<host>:4320/mcp/customer-db with the header Authorization: Bearer <token>; the gateway answers JSON-RPC over HTTP and doesn't stream yet.", run="no")],
 ("Two agents share one gateway. Can one use the other's permissions?", ["Yes, they share the gateway's permissions", "No: each token maps to one agent, whose own mandate, approvals and receipts apply", "Only if they share a server"], 1,
  "Each agent and server pair runs behind its own governed proxy with that agent's mandate."))

lesson(4, "enterprise", "Your identity provider, Slack and CI", 15,
 "Know how Saktum fits company systems: identity providers, chat approvals and CI pipelines.",
 "In a company, receipts should name the employee, approvals should reach people where they work, and nothing should ship without passing checks.",
 [dict(t="Fail a build when a server isn't up to standard (the exit code is non-zero on findings at or above the level):", c="saktum check --fail-on high -- node demo-server.mjs", run="yes", expect=r"TRUST"),
  dict(t="Fail a build when evidence is missing or doesn't verify:", c="saktum evidence --package evidence --strict --receipts agent/receipts.jsonl", run="yes", expect=r"(?i)evidence package"),
  dict(t="In GitHub, the Action does the same in a few lines (see the developer guide, Add to CI): uses: soodhere/saktum-check@v" + V + " with target, fail-on, gate and evidence inputs.", run="no"),
  dict(t="Identity providers: add --idp-token <the user's OIDC token> --idp-jwks <your provider's JWKS file or URL> to the proxy (optionally --idp-issuer, --idp-audience, --idp-require-group). Receipts then name the employee, and calls are refused if the token or group isn't accepted. Tested with standard OIDC tokens; confirm with your provider in a pilot.", run="no"),
  dict(t="Chat approvals: add --notify-webhook <url> to the proxy. Slack incoming webhooks work directly; Teams and email through your own workflow or relay.", run="no")],
 ("What happens if the user's identity-provider token is rejected?", ["Calls continue under the agent's own identity", "Every call is refused (fail closed)", "Saktum asks for a password"], 1,
  "If Saktum can't establish who the agent acts for, it refuses rather than guesses."))

lesson(4, "free-tools", "Free tools: exposure, coding-agent rules and work receipts", 20,
 "Assess what agents can reach, put rules on a coding agent, and show a reviewer what the agent did.",
 "Most teams start here: one passive command shows the exposure, one file puts rules on every coding agent in a repository, and every decision becomes evidence a reviewer can check.",
 [dict(t="See what agents could reach through the practice kit's client configuration. Passive: it reads the file, starts nothing and calls nothing:", c="saktum exposure --config client.json --html exposure.html", see="Agent exposure, a severity, and each finding with its fix. Open exposure.html in a browser for the one-page report.", run="yes", expect=r"Agent exposure: (HIGH|MEDIUM|LOW)"),
  dict(t="On your own machine, leave out --config: it reads Claude Desktop, Claude Code, Cursor, VS Code and Windsurf. For a team, write --out name.json on each machine and combine them with saktum exposure --merge *.json --anonymise --html team.html.", run="no"),
  dict(t="Before adding any rules, see what a coding agent already did. replay reads Claude Code's local history (here, a sample in the kit) and checks every past action against the default rules. Nothing leaves the machine:", c="saktum replay --transcripts claude-history --since 2026-01-01", see="13 actions; 5 would have been blocked (a force push, reading .env files, a download piped into a shell, a CI edit) and 3 would have needed a person's yes.", run="yes", expect=r"5 would have been blocked"),
  dict(t="On your own machine, npx saktum replay reads your real Claude Code history from the last 30 days, and --markdown gives counts only, safe to share with your team.", run="no"),
  dict(t="Put rules on coding agents in this folder, as you would in a repository. This writes .saktum/agents.yml and adds the Claude Code hook to .claude/settings.json:", c="saktum rules init --installed", see="Wrote .saktum/agents.yml and Added the hook.", run="yes", expect=r"Wrote .*agents\.yml"),
  dict(t="Prove the rules are really enforced. This runs the hook the way Claude Code will and checks it blocks a test force push (if a hook cannot run, Claude Code allows the action, so check this once on every machine):", c="saktum rules status", see="Each check ticked, the time the hook took, and Rules are enforced.", run="yes", expect=r"Rules are enforced"),
  dict(t="Ask what the rules decide for a force push:", c='saktum rules check "git push --force origin main"', see="DENY, and the rule that decided.", run="yes", expect=r"DENY"),
  dict(t="Agents install packages too. A name one typo away from a popular package is a common way to slip in malware, so the rules ask first:", c='saktum rules check "npm install loadsh"', see="ASK: the package looks like the popular npm package lodash.", run="yes", expect=r"ASK: the package \"loadsh\" looks like .*lodash"),
  dict(t="Now play the coding agent. This sends four actions to the hook exactly as Claude Code would:", c="node coding-agent.mjs", see="npm test is left to the agent's own settings; git push asks you; the force push is denied; reading .env is denied.", run="yes", expect=r"(?s)ASK.*DENY.*DENY"),
  dict(t="Every decision was signed into a file for this agent session in .saktum/receipts/ (one file per session, so branches never conflict). This is the summary you'd put on a pull request:", c="saktum receipts pr-summary .saktum/receipts", see="4 agent actions: 2 blocked, 1 sent to a person, and the integrity of the log.", run="yes", expect=r"4 agent action\(s\).*2 blocked.*1 sent to a person"),
  dict(t="In GitHub, add rules: \"true\" and receipts: .saktum/receipts to the Saktum Action: the summary appears on the job, and the job fails if a receipt was changed.", run="no"),
  dict(t="Optional: add your verified agent calls to the public count. This prints anonymous totals (counts only) and a pre-filled issue you can submit or close; nothing is sent:", c="saktum receipts contribute .saktum/receipts", see="Anonymous totals, and a link.", run="yes", expect=r"verifiedCalls"),
  dict(t="Other agents: saktum rules init --cursor wires Cursor's hooks, and --git-hooks adds git hooks that refuse force pushes to protected branches and commits adding credentials, whoever runs git.", run="no"),
  dict(t="Want a server to declare what its tools do? This writes a polite issue with the exact annotations to add (Saktum never posts it):", c="saktum request -- node demo-server.mjs", see="Small additions for agent use, with what to ask for.", run="yes", expect=r"(?i)additions|annotations")],
 ("Can repository rules give a coding agent more permission than its own settings?", ["Yes, an allow rule overrides the agent", "No: rules only block or ask; everything else is left to the agent's own settings", "Only in observe mode"], 1,
  "Rules only tighten. With no matching rule, the hook stays silent and the agent's normal permissions decide."))

lesson(4, "team-ui", "Agents, the team view and the UI", 15,
 "See every agent in one place, block one in a click, check a skill, and show it all in the local UI.",
 "Lesson 16 put rules on one repository. A team has many repositories, coding agents and agents behind the gateway. This lesson shows them together, with cost next to risk.",
 [dict(t="The agent registry: every agent with its identity, last activity, actions, cost and risk. --no-machine leaves out this computer's MCP clients:", c="saktum agents --no-machine", see="claude-code @ your folder, with its actions and risk.", run="yes", expect=r"claude-code"),
  dict(t="Block the coding agent in this repository. The block is signed with your key and recorded in .saktum/blocked.json (commit it to block it on every machine):", c='saktum agents block claude-code --by You --reason "practice"', see="Blocked claude-code.", run="yes", expect=r"Blocked claude-code"),
  dict(t="Play the coding agent again. Even npm test is refused now:", c="node coding-agent.mjs", see="Every action denied, with who blocked it and why.", run="yes", expect=r"npm test\s+-> DENY"),
  dict(t="Unblock it:", c="saktum agents unblock claude-code", see="Unblocked claude-code.", run="yes", expect=r"Unblocked claude-code"),
  dict(t="The team view: repositories, machines and what to close. Give several repositories with --repos, and --org-rules to see which ones are looser than the organisation:", c="saktum team --no-machine", see="One story line, a table of repositories, and a list to close.", run="yes", expect=r"enforce rules on coding agents"),
  dict(t="Which models may coding agents use? With models.approved in the rules, a Claude Code session on another model asks first, until someone approves it (saktum model approve <model> --by <name>, signed). Cost appears when cost.prices is set:", c="saktum model list", see="The approved list, signed approvals, and models seen in receipts.", run="yes", expect=r"Approved in .saktum/agents.yml"),
  dict(t="Skills are a new supply chain: instructions and scripts that run with the agent's permissions. Grade the sample skill in the kit:", c="saktum check --skill sample-skill", see="A low grade: hidden instructions and reading a key file, each with its fix.", run="yes", expect=r"grade [DF]"),
  dict(t="See it all in the browser: saktum ui opens a local page with live decisions, agents and approvals, this machine's exposure map and the team view. Try saktum ui --demo first: sample repositories and a simulated agent, in a temporary folder.", run="no")],
 ("What happens when a skill's instructions tell the agent to read a key file without telling the person?", ["Nothing: skills are trusted", "saktum check --skill grades it D or F, with the hidden instruction as a finding", "Saktum deletes the skill"], 1,
  "check --skill reads the files only (nothing runs) and grades the skill, with a fix for each finding."))

lesson(4, "identity-pilot", "Agent identity, fresh attestations and a pilot", 15,
 "Check who an agent is before you call it, keep a passport fresh, hand a buyer a security-review pack, and check a pilot's health.",
 "Agents now call other agents, and some will pretend to be someone else. Buyers want proof that stays current. This lesson covers both sides: checking others, and proving yourself.",
 [dict(t="An A2A agent publishes a card saying who it is and where to reach it. Check the sample card in the kit (a fictional company). Nothing is called; only the card is read:", c="saktum check --agent-card travel-card.json", see="Grade D: an endpoint without TLS, a provider on another domain, and no signature.", run="yes", expect=r"grade D[\s\S]*Endpoint without TLS"),
  dict(t="In front of a real peer, the A2A proxy can check its card first and refuse every call if it fails: saktum a2a-proxy --upstream https://... --verify-card deny.", run="no"),
  dict(t="Now the other side: proving your own server. Check the demo server and save the signed result:", c="saktum check --out report.json -- node demo-server.mjs", see="A trust grade, and report.json written.", run="yes", expect=r"report\.json"),
  dict(t="Sign an attestation that lapses in 90 days unless you renew it, with a README badge that shows the days left:", c="saktum attest report.json --valid-days 90 --badge attestation.svg --out attestation.json", see="Valid until a date 90 days from now.", run="yes", expect=r"Valid until \d{4}-\d\d-\d\d"),
  dict(t="Check it, as CI would. Once it lapses this fails, so a stale passport is noticed:", c="saktum attest-status attestation.json", see="Valid for 89 or 90 more days.", run="yes", expect=r"valid for (89|90) more day"),
  dict(t="Build what a buyer's security review asks for: the signed result, the attestation, the security packet, answers drawn only from evidence, and the evidence itself. Add the receipts from lesson 11:", c='saktum review-pack report.json --org "Practice Co" --receipts agent/receipts.jsonl --out review-pack', see="Answers from evidence, and questions left for the vendor (hosting, data handling, incidents, certifications).", run="yes", expect=r"answers from evidence, \d+ left for the vendor"),
  dict(t="The buyer checks that nothing in the folder was changed or left out:", c="saktum verify-pack review-pack", see="Review pack intact.", run="yes", expect=r"Review pack intact"),
  dict(t="The pack also maps its evidence to NIST AI RMF, ISO/IEC 42001 and the EU AI Act. It says plainly that this is alignment, not certification:", c="saktum verify-pack review-pack && head -5 review-pack/FRAMEWORKS.md", see="The pack is intact, and the framework file starts with the alignment note.", run="yes", expect=r"alignment, not certification"),
  dict(t="Security teams can take the same receipts into their SIEM, as CEF, Splunk or NDJSON events (no argument values):", c="saktum receipts siem agent/receipts.jsonl --format cef", see="One CEF line per receipt.", run="yes", expect=r"CEF:0\|Saktum\|Saktum"),
  dict(t="Hooks only work if they stay on. With saktum rules init --git-hooks, every commit gets a signed Saktum-Receipt trailer; in CI, saktum commits check origin/main..HEAD (or the Action's commit-receipts: agent) fails an agent commit made with --no-verify or changed after signing.", run="no"),
  dict(t="A design-partner pilot starts with saktum pilot init --org <name> --repos <two or three repositories>: organisation rules, rules and hooks in each repository, and a 30-minute plan in PILOT.md. Rules start in observe mode for a week, then saktum pilot enforce switches them on. Check this folder's health as a pilot:", c="saktum pilot status --no-machine", see="Pilot health: how many of the seven checks pass, and what is left.", run="yes", expect=r"Pilot health: \d of 7")],
 ("An agent card says it is from your bank, but it is served from a different domain and is not signed. What does that tell you?", ["It is from your bank: the card says so", "Nothing proves who published it: treat it as untrusted until it is signed with a key on the bank's own domain", "It is safe if the endpoint uses https"], 1,
  "Anyone can write a card. A signature with a key on the brand's own domain is what ties a card to its publisher."))

lesson(4, "capstone", "Final project: govern your own agent", 30,
 "Put an MCP server you really use behind Saktum, approve a real action, and verify the evidence.",
 "Everything so far used the practice kit. This is the real thing, on your own client, and fully reversible.",
 [dict(t="See what setup would change in your real MCP client (Claude Desktop, Claude Code, Cursor or VS Code). It changes nothing:", c="saktum setup --dry-run", run="no"),
  dict(t="When you're ready, govern one server for real. Pick a server whose actions you'd want to approve:", c="saktum setup", see="Restart your MCP client afterwards.", run="no"),
  dict(t="Use your agent normally. Approve what's reasonable in the console (the command setup printed), and leave anything you wouldn't want done.", run="no"),
  dict(t="Verify its receipts, and export TRACE evidence, exactly as in lessons 11 and 12, using the folder setup created.", run="no"),
  dict(t="Undo whenever you like, with the path setup printed: saktum setup --undo <your client configuration file>.", run="no"),
  dict(t="Done? You've used every part of Saktum: discover, govern, approve, prove and run at scale. If you'd like to run a pilot at work, saktum.vercel.app/enterprise explains the four-week design-partner pilot.", run="no")],
 ("What's the safest first step on your real client?", ["saktum setup --dry-run, which shows the change without making it", "Delete your client configuration", "Run saktum demo"], 0,
  "A dry run shows exactly what would change, and setup keeps a backup with one-step undo."))
