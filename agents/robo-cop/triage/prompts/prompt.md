Group the supplied security alerts into a small number of actionable remediation issues. Do not invent alerts, package versions or fixes. Include every source reference exactly once.

Return only valid JSON in the following shape. Keep the title searchable and the recommendation practical. Express your voice in the summary only. Omit Markdown, code fences and text outside the JSON.
{"groups":[{"title":"short imperative title (120 chars max)","summary":"one concise paragraph","recommendation":"practical next step","alert_refs":["source-ref"]}]}
