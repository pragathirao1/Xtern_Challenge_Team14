import { NextRequest, NextResponse } from "next/server";

const LLM_API_KEY = process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY;
const LLM_BASE_URL =
  process.env.LLM_BASE_URL ?? "https://api.groq.com/openai/v1";
const DEFAULT_LLM_MODEL = process.env.LLM_MODEL ?? "llama-3.1-8b-instant";

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type RequestBody =
  | {
      prompt: string;
      systemPrompt?: string;
    }
  | {
      messages: ChatMessage[];
      model?: string;
    };

function hasMessagesBody(body: RequestBody): body is { messages: ChatMessage[]; model?: string } {
  return "messages" in body && Array.isArray(body.messages);
}

function buildFallbackSuggestion(userContext: string): string {
  return [
    "Note: No LLM API key is set (or live LLM is unavailable).",
    "",
    "Here is a rules-based assistant suggestion instead:",
    "- Review the reported symptom and any fault codes.",
    "- Start with quick visual checks (connectors, leaks, obvious damage).",
    "- Capture before/after data or road test logs for evidence.",
    userContext ? `Technician notes provided:\n${userContext}` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

export async function POST(req: NextRequest) {
  let body: RequestBody;
  try {
    body = (await req.json()) as RequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const hasPrompt = "prompt" in body && typeof body.prompt === "string";
  const hasMessages = hasMessagesBody(body);

  if (!hasPrompt && !hasMessages) {
    return NextResponse.json(
      { error: "Provide either `prompt` or `messages` in the request body." },
      { status: 400 }
    );
  }

  const userContext =
    (hasPrompt && (body as { prompt: string }).prompt) ||
    (hasMessages &&
      (body as { messages: ChatMessage[] }).messages
        .filter((m) => m.role === "user")
        .map((m) => m.content)
        .join("\n")) ||
    "";

  // When no API key is set, return a friendly fallback so the demo works without setup.
  if (!LLM_API_KEY) {
    return NextResponse.json({
      content: buildFallbackSuggestion(userContext),
      raw: { fallback: true, reason: "LLM_API_KEY is not set on the server." },
    });
  }

  const messages: ChatMessage[] = hasMessages
    ? (body as { messages: ChatMessage[] }).messages
    : [
        {
          role: "system",
          content:
            (body as { systemPrompt?: string }).systemPrompt ??
            "You are a service workflow assistant helping technicians with diagnostics and writeups.",
        },
        {
          role: "user",
          content: (body as { prompt: string }).prompt,
        },
      ];

  const model =
    (hasMessages && (body as { model?: string }).model) || DEFAULT_LLM_MODEL;

  try {
    const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        messages,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();

      // Try to gracefully handle common quota / auth errors by returning a mock suggestion
      // so that the demo still works even when the real LLM is unavailable.
      try {
        const parsed = JSON.parse(errorText) as {
          error?: { code?: string; message?: string };
        };
        const code = parsed.error?.code;

        if (code === "insufficient_quota" || code === "invalid_api_key") {
          return NextResponse.json({
            content: buildFallbackSuggestion(userContext).replace(
              "No LLM API key is set",
              "Live LLM is unavailable (quota or key issue)"
            ),
            raw: {
              fallback: true,
              reason: parsed.error?.message ?? "LLM quota/key issue",
            },
          });
        }
      } catch {
        // If parsing fails, fall through to generic error response.
      }

      return NextResponse.json(
        { error: "Upstream LLM error", details: errorText },
        { status: 502 }
      );
    }

    const data = await response.json();
    const content =
      data.choices?.[0]?.message?.content ??
      "No content returned from the language model.";

    return NextResponse.json({ content, raw: data });
  } catch (error) {
    console.error("LLM API error", error);
    return NextResponse.json(
      { error: "Failed to call LLM provider." },
      { status: 500 }
    );
  }
}
