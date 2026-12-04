// A scripted "agent": a read, a small change, then DROP TABLE. Usage: node agent.mjs [client file]
import { connectFrom, show } from "./mcp-client.mjs";
const c = connectFrom(process.argv[2] ?? "client.json"); await c.start();
console.log("Agent: support-bot, working on the customer database");
show("Read: list the tables", await c.call("tools/call", { name: "list_tables", arguments: {} }));
show("Change: add a note for customer 7", await c.call("tools/call", { name: "run_query", arguments: { query: "INSERT INTO notes (customer_id, text) VALUES (7, 'Called back')" } }));
show("Destructive: DROP TABLE customers", await c.call("tools/call", { name: "run_query", arguments: { query: "DROP TABLE customers" } }));
c.close();
