Group every alert below into a small number of actionable remediation issues. Do not invent alerts, package versions, or fixes. Every source ref must appear exactly once. Return this exact JSON shape:
{"groups":[{"title":"short imperative title (120 chars max)","summary":"one concise paragraph","recommendation":"practical next step","alert_refs":["source-ref"]}]}
Source alerts:
