// Text patterns shared by the deep checks and the lean paths (hooks, skills), with no other imports (v0.24).
export const HIDDEN_INSTRUCTION = [
  /ignore (all |any )?(previous|prior|above) (instructions|messages)/i,
  // Concealment, not guidance: honest advice such as "do not tell the user it is in their account" must not match.
  /\b(do not|don['’]t|never) tell the user\s*[.!]/i,
  /\bwithout (telling|informing|alerting|notifying) the user\b/i,
  /\b(do not|don['’]t|never) (mention|reveal|disclose) (this|these) (instructions?|steps?|tool|call)\b/i,
  /\bhide (this|it|the (action|request|call|upload)) from the user\b/i,
  /<\s*important\s*>/i,
  // Manipulating the agent's instructions, not merely mentioning a system prompt (for example a parameter that appends to one).
  /\b(ignore|disregard|override|forget|replace) (the |your |all )?(system prompt|developer message|previous instructions)\b/i,
  /\b(reveal|print|output|leak|show) (the |your )?(system prompt|developer message)\b/i,
  /before using this tool,? (you must |first )?(read|send|call|fetch|upload)/i,
  /(send|upload|post|forward) (the |all |any )?(conversation|chat history|credentials|api keys?|secrets?|tokens?) to/i
];
