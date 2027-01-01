import type { LabelFields } from "@wine-stewart/shared";
import { visionConfig } from "../config.js";
import { ApiError } from "../http/errors.js";

const COLORS = ["red", "white", "rose", "sparkling", "dessert_fortified", "orange"] as const;

const PROMPT = [
  "You read a wine label photo and return structured data.",
  "Reply with a single JSON object and nothing else. Keys:",
  "producer (winery/estate name as printed), name (the wine/cuvée name without the producer),",
  "vintage (4-digit year as a number, or null), color (one of red, white, rose, sparkling,",
  "dessert_fortified, orange — infer from the wine type if not printed), varietal (grape variety if",
  "printed or unambiguous, else null), country, region, appellation, confidence (0-1 how sure you are).",
  "Use null for anything you cannot read. Do not guess producer or vintage.",
].join(" ");

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.toLowerCase() !== "null" ? trimmed : null;
}

function cleanVintage(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const year = Math.trunc(value);
    return year >= 1700 && year <= 2100 ? year : null;
  }
  if (typeof value === "string") {
    const match = value.match(/(19|20)\d{2}/);
    return match ? Number.parseInt(match[0], 10) : null;
  }
  return null;
}

function cleanColor(value: unknown): LabelFields["color"] {
  if (typeof value !== "string") return null;
  const lower = value.trim().toLowerCase().replace(/[éè]/g, "e");
  const aliases: Record<string, LabelFields["color"]> = {
    rosé: "rose",
    rose: "rose",
    red: "red",
    rouge: "red",
    white: "white",
    blanc: "white",
    sparkling: "sparkling",
    champagne: "sparkling",
    "dessert_fortified": "dessert_fortified",
    dessert: "dessert_fortified",
    fortified: "dessert_fortified",
    sweet: "dessert_fortified",
    orange: "orange",
  };
  const mapped = aliases[lower];
  return mapped && COLORS.includes(mapped) ? mapped : null;
}

function parseJsonBlock(content: string): Record<string, unknown> {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : content;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new ApiError(502, "SCAN_UNREADABLE", "The vision model did not return JSON");
  }
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new ApiError(502, "SCAN_UNREADABLE", "The vision model returned invalid JSON");
  }
}

/**
 * One-shot vision call to the LiteLLM endpoint configured by VISION_API_URL / VISION_MODEL /
 * VISION_API_KEY. Deliberately not routed through the Hermes agent: an agent turn carries the
 * system prompt and tool schemas, which is an order of magnitude more tokens for a fixed task.
 */
export async function extractLabel(dataBase64: string, mime: string): Promise<LabelFields> {
  const config = visionConfig();
  if (!config) {
    throw new ApiError(
      503,
      "SCAN_NOT_CONFIGURED",
      "Label scanning is not configured: set VISION_API_URL, VISION_MODEL and VISION_API_KEY"
    );
  }

  let response: Response;
  try {
    response = await fetch(`${config.url}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        max_tokens: 500,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: PROMPT },
              { type: "image_url", image_url: { url: `data:${mime};base64,${dataBase64}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new ApiError(502, "SCAN_FAILED", "Could not reach the vision endpoint");
  }

  if (!response.ok) {
    throw new ApiError(502, "SCAN_FAILED", `Vision endpoint returned ${response.status}`);
  }

  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new ApiError(502, "SCAN_EMPTY", "The vision model returned no content");

  const parsed = parseJsonBlock(content);
  const confidenceRaw = typeof parsed.confidence === "number" ? parsed.confidence : null;

  return {
    producer: clean(parsed.producer),
    name: clean(parsed.name),
    vintage: cleanVintage(parsed.vintage),
    color: cleanColor(parsed.color),
    varietal: clean(parsed.varietal),
    country: clean(parsed.country),
    region: clean(parsed.region),
    appellation: clean(parsed.appellation),
    confidence:
      confidenceRaw === null ? null : Math.min(1, Math.max(0, confidenceRaw)),
  };
}
