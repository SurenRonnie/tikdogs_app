import fs from "node:fs";
import { config } from "../config";

/**
 * AI layer on NVIDIA NIM (OpenAI-compatible API at integrate.api.nvidia.com).
 * Every call happens on the server (worker or API), never in the app, so the key stays private.
 * When NVIDIA_API_KEY is missing every function degrades to a neutral result: the app keeps working.
 */
export const aiEnabled = () => !!config.NVIDIA_API_KEY;

export class AiUnavailable extends Error {
  constructor(msg = "ai_not_configured") {
    super(msg);
  }
}

type Content = string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[];
interface Msg {
  role: "system" | "user" | "assistant";
  content: Content;
}

async function nim<T>(path: string, body: unknown, timeoutMs = 45_000): Promise<T> {
  if (!config.NVIDIA_API_KEY) throw new AiUnavailable();
  const res = await fetch(`${config.NVIDIA_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.NVIDIA_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`NVIDIA ${path} ${res.status}: ${(await res.text()).slice(0, 400)}`);
  return (await res.json()) as T;
}

/** Strip reasoning blocks some models emit, return plain text */
function clean(text: string) {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

export async function chat(model: string, messages: Msg[], maxTokens = 600, temperature = 0.4): Promise<string> {
  const out = await nim<{ choices: { message: { content: string | null } }[] }>("/chat/completions", {
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
    // Nemotron models reason by default and spend the token budget "thinking"; we want direct answers
    chat_template_kwargs: { enable_thinking: false },
  });
  return clean(out.choices?.[0]?.message?.content ?? "");
}

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter) */
export function parseJson<T>(text: string): T | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}

const dataUri = (file: string) => `data:image/jpeg;base64,${fs.readFileSync(file).toString("base64")}`;

// ---------------------------------------------------------------------------------------------
// 1. Video understanding: dog check + breed + moderation + caption + hashtags + "dog thought"
// ---------------------------------------------------------------------------------------------
export interface VideoAnalysis {
  isDog: boolean | null; // null = not analysed (AI off / error) → allowed through
  dogConfidence?: number;
  breeds: string[];
  labels: string[];
  moderation: { safe: boolean; categories: string[] };
  suggestedCaption?: string;
  suggestedHashtags: string[];
  dogThought?: string; // funny first-person line shown as a speech bubble in the feed
  description?: string; // one-line scene description (feeds semantic search)
}

const NEUTRAL: VideoAnalysis = {
  isDog: null,
  breeds: [],
  labels: [],
  moderation: { safe: true, categories: [] },
  suggestedHashtags: [],
};

const VIDEO_PROMPT = `You review videos for TikDogs, a social app ONLY for dog videos.
The image is a 2x2 grid of 4 frames from one short video, in time order.
Reply with ONLY a JSON object, no other text:
{
 "isDog": boolean,            // true if a real dog is clearly a main subject
 "dogConfidence": number,     // 0..1
 "breeds": string[],          // likely breed(s), e.g. ["German Shepherd"]; "Mixed breed" if unsure; [] if no dog
 "labels": string[],          // 3-6 short activity/scene tags, e.g. ["fetch","beach","puppy"]
 "safe": boolean,             // false if animal cruelty, violence, gore, nudity or other harmful content
 "unsafeCategories": string[],
 "caption": string,           // fun caption under 100 chars, may use 1 emoji
 "hashtags": string[],        // 4-6 lowercase hashtags without #
 "dogThought": string,        // what the dog might be thinking, first person, funny, under 60 chars
 "description": string        // one factual sentence: the dog(s), what they do, where
}`;

export async function analyzeVideoFrames(framePaths: string[], userCaption: string, sheetPath?: string): Promise<VideoAnalysis> {
  if (!aiEnabled() || (!sheetPath && framePaths.length === 0)) return NEUTRAL;
  try {
    const img = dataUri(sheetPath ?? framePaths[Math.floor(framePaths.length / 2)]);
    const reply = await chat(
      config.NVIDIA_VISION_MODEL,
      [
        {
          role: "user",
          content: [
            { type: "text", text: `${VIDEO_PROMPT}\n\nUploader's caption: ${JSON.stringify(userCaption || "")}` },
            { type: "image_url", image_url: { url: img } },
          ],
        },
      ],
      500,
      0.2
    );
    const j = parseJson<any>(reply);
    if (!j) {
      console.warn("[ai] unparseable video analysis:", reply.slice(0, 200));
      return NEUTRAL;
    }
    return {
      isDog: typeof j.isDog === "boolean" ? j.isDog : null,
      dogConfidence: Number(j.dogConfidence) || undefined,
      breeds: (j.breeds ?? []).map(String).slice(0, 3),
      labels: (j.labels ?? []).map(String).slice(0, 6),
      moderation: { safe: j.safe !== false, categories: (j.unsafeCategories ?? []).map(String) },
      suggestedCaption: j.caption ? String(j.caption).slice(0, 150) : undefined,
      suggestedHashtags: (j.hashtags ?? []).map((h: string) => String(h).replace(/^#/, "").toLowerCase()).slice(0, 6),
      dogThought: j.dogThought ? String(j.dogThought).slice(0, 80) : undefined,
      description: j.description ? String(j.description).slice(0, 300) : undefined,
    };
  } catch (e: any) {
    // Never block uploads on an AI outage: publish unanalysed, admin can review
    console.warn("[ai] video analysis failed:", e.message);
    return NEUTRAL;
  }
}

// ---------------------------------------------------------------------------------------------
// 2. Breed scanner (photo → breed + fun fact)
// ---------------------------------------------------------------------------------------------
export interface BreedResult {
  isDog: boolean;
  breed: string;
  confidence: number;
  traits: string[];
  funFact: string;
}

export async function scanBreed(imageFile: string): Promise<BreedResult> {
  const reply = await chat(
    config.NVIDIA_VISION_MODEL,
    [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `Identify the dog in this photo. Reply with ONLY JSON:
{"isDog": boolean, "breed": string, "confidence": number 0..1, "traits": string[3] (short temperament traits), "funFact": string (one fun fact about the breed, under 140 chars)}
If there is no dog, set isDog false and breed "".`,
          },
          { type: "image_url", image_url: { url: dataUri(imageFile) } },
        ],
      },
    ],
    300,
    0.2
  );
  const j = parseJson<BreedResult>(reply);
  if (!j) throw new Error("unparseable breed reply");
  return j;
}

// ---------------------------------------------------------------------------------------------
// 3. PawPal assistant (dog care / training chat)
// ---------------------------------------------------------------------------------------------
const PAWPAL_SYSTEM = `You are PawPal, the friendly dog-care assistant inside the TikDogs app.
Help with dog training, behaviour, nutrition, grooming, breeds and fun activities. Be warm, practical and brief (under 120 words), use simple language and the occasional dog emoji.
You are not a veterinarian: for injuries, poisoning, illness symptoms or emergencies, tell the user to contact a vet immediately.
Politely decline topics unrelated to dogs and pets.`;

export async function pawPal(history: { role: "user" | "assistant"; content: string }[]) {
  return chat(config.NVIDIA_TEXT_MODEL, [{ role: "system", content: PAWPAL_SYSTEM }, ...history.slice(-12)], 400, 0.6);
}

// ---------------------------------------------------------------------------------------------
// 4. Comment moderation
// ---------------------------------------------------------------------------------------------
export async function moderateText(text: string): Promise<{ allowed: boolean; reason?: string }> {
  if (!aiEnabled()) return { allowed: true };
  try {
    const reply = await chat(
      config.NVIDIA_TEXT_MODEL,
      [
        {
          role: "system",
          content:
            'You moderate comments on a friendly dog video app. Block harassment, hate, threats, sexual content, spam/scam links, and encouragement of animal cruelty. Allow normal jokes and mild slang. Reply ONLY JSON: {"allowed": boolean, "reason": string}',
        },
        { role: "user", content: text },
      ],
      80,
      0
    );
    const j = parseJson<{ allowed: boolean; reason?: string }>(reply);
    return j ?? { allowed: true };
  } catch {
    return { allowed: true }; // fail open on outages; reports + admin review catch the rest
  }
}

// ---------------------------------------------------------------------------------------------
// 5. Translation (captions / comments)
// ---------------------------------------------------------------------------------------------
export async function translate(text: string, target: string) {
  // The 120B model is far better at Indian languages (Tamil, Hindi…) than the 30B text model, same latency
  return chat(
    config.NVIDIA_VISION_MODEL,
    [
      { role: "system", content: `Translate the user's text to ${target}. Keep emojis and #hashtags unchanged. Reply with only the translation.` },
      { role: "user", content: text },
    ],
    400,
    0
  );
}

// ---------------------------------------------------------------------------------------------
// 6. Embeddings: semantic vectors for "Ask AI" search + similar videos.
//    Videos are embedded from their AI scene description + caption + breeds + labels ("passage"),
//    search text is embedded as a "query" — same vector space, so meaning matches, not keywords.
// ---------------------------------------------------------------------------------------------
export async function embed(text: string, kind: "query" | "passage"): Promise<number[] | null> {
  if (!aiEnabled() || !text.trim()) return null;
  try {
    const out = await nim<{ data: { embedding: number[] }[] }>("/embeddings", {
      model: config.NVIDIA_EMBED_MODEL,
      input: [text.slice(0, 2000)],
      input_type: kind,
      encoding_format: "float",
    });
    return out.data?.[0]?.embedding ?? null;
  } catch (e: any) {
    console.warn("[ai] embed failed:", e.message);
    return null;
  }
}

export function extractHashtags(text: string): string[] {
  return [...new Set((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.slice(1).toLowerCase()))];
}
