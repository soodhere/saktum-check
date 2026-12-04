// Saktum Academy, lesson 7. Cedar policies: any matching "forbid" wins; otherwise a "permit" is required.
permit(principal, action, resource);

// Never drop a table, whatever the mandate allows.
forbid(principal, action == Action::"run_query", resource) when { context.query like "DROP*" };
