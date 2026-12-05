import fs from "node:fs/promises";
import path from "node:path";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  throw new Error("Missing GEMINI_API_KEY environment variable.");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callGeminiWithRetry(key, payload, retries = 3) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${key}`;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      return await res.json();
    }

    const errText = await res.text();
    if (res.status === 429 && attempt < retries) {
      const waitMs = (attempt + 1) * 5000;
      console.warn(`Rate limited (429). Retrying in ${waitMs / 1000}s...`);
      await sleep(waitMs);
      continue;
    }

    throw new Error(`Gemini API error ${res.status}: ${errText}`);
  }
}

const nowMy = new Date(
  new Date().toLocaleString("en-US", { timeZone: "Asia/Kuala_Lumpur" })
);
const todayLabel = nowMy.toLocaleDateString("en-MY", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kuala_Lumpur",
});

const prompt = `
Generate today's Klang Valley e-hailing tactical briefing JSON for ${todayLabel} (Asia/Kuala_Lumpur) and the next 7 days.
Follow these rules strictly:
- Focus on Klang Valley corridors and venues (MITEC, KLCC, Bukit Jalil, Sunway/JCPAC, 1 Utama/PJPAC, 3 Damansara/Idea Live, LaLaport/Zepp, KLPAC, WTCKL, MVEC, Setia City, Genting, KLIA T1/T2, TBG, TBS, KL Sentral, Port Klang Cruise Terminal).
- Every event must state what it is, who the crowd is, and why they book e-hailing, plus staging/exit timing and road/flood/transit traps.
- Never output raw temperatures without plain-English feel (oppressively hot/muggy, warm and sticky, cool/comfortable) and cabin AC guidance.
- Never include static RON95/RON97/diesel pump price filler.

Return ONLY valid JSON matching this schema:
{
  "updatedAt": "ISO timestamp",
  "dateLabel": "${todayLabel}",
  "headlineCall": "string",
  "nextBigEvent": "string",
  "windows": [
    { "window": "string", "corridorApp": "string", "hooks": "string", "trap": "string" }
  ],
  "thermalAndAc": {
    "morningMidday": "string",
    "afternoonStorm": "string",
    "eveningNight": "string"
  },
  "disruptions": [
    { "title": "string", "detail": "string", "severity": "alert" }
  ],
  "events": [
    {
      "id": "string",
      "dayGroup": "today",
      "dateTime": "string",
      "title": "string",
      "venue": "string",
      "tier": "High",
      "coords": [3.139, 101.6869],
      "summary": "string",
      "play": "string",
      "trap": "string"
    }
  ]
}
`;

const outPath = path.resolve("public/briefing.json");

try {
  const data = await callGeminiWithRetry(apiKey, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }],
    generationConfig: {
      responseMimeType: "application/json",
    },
  });

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Empty response from Gemini API.");
  }

  const cleanedJson = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const parsed = JSON.parse(cleanedJson);
  parsed.updatedAt = new Date().toISOString();

  await fs.writeFile(outPath, JSON.stringify(parsed, null, 2) + "\n", "utf8");
  console.log("Wrote", outPath);
} catch (err) {
  console.warn("Briefing refresh fell back to existing file:", err.message);
  await fs.access(outPath);
}
