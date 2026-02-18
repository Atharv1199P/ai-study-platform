import { serve } from "https://deno.land/std/http/server.ts";

// ✅ CORS (TOP OF FILE)
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ASSEMBLY_API = "https://api.assemblyai.com/v2/transcript";
const ASSEMBLY_UPLOAD = "https://api.assemblyai.com/v2/upload";

function jsonResponse(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
    },
  });
}

async function createTranscript(apiKey: string, audioUrl: string) {
  const res = await fetch(ASSEMBLY_API, {
    method: "POST",
    headers: {
      Authorization: apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      audio_url: audioUrl,
    }),
  });

  if (!res.ok) {
    throw new Error(`AssemblyAI create failed: ${res.status}`);
  }

  return await res.json();
}

async function pollTranscript(apiKey: string, id: string) {
  while (true) {
    const res = await fetch(`${ASSEMBLY_API}/${id}`, {
      headers: { Authorization: apiKey },
    });

    if (!res.ok) {
      throw new Error(`AssemblyAI poll failed: ${res.status}`);
    }

    const data = await res.json();

    if (data.status === "completed") return data;
    if (data.status === "failed") throw new Error("Transcription failed");

    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function uploadToAssembly(apiKey: string, buffer: ArrayBuffer) {
  const res = await fetch(ASSEMBLY_UPLOAD, {
    method: "POST",
    headers: { Authorization: apiKey },
    body: buffer,
  });

  if (!res.ok) {
    throw new Error(`AssemblyAI upload failed: ${res.status}`);
  }

  return await res.json(); // { upload_url }
}

serve(async (req) => {
  // ✅ CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("ASSEMBLYAI_API_KEY");
    if (!apiKey) {
      return jsonResponse({ error: "Missing ASSEMBLYAI_API_KEY" }, 500);
    }

    let signedUrl = "";
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = await req.json();
      signedUrl = body?.signedUrl || "";
    } else if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file") as File | null;
      signedUrl = (form.get("signedUrl") as string) || "";

      if (!signedUrl && file) {
        const buffer = await file.arrayBuffer();
        const upload = await uploadToAssembly(apiKey, buffer);
        signedUrl = upload.upload_url;
      }
    }

    if (!signedUrl) {
      return jsonResponse({ error: "signedUrl or file required" }, 400);
    }

    const created = await createTranscript(apiKey, signedUrl);
    const transcriptId = created.id;

    const result = await pollTranscript(apiKey, transcriptId);

    return jsonResponse({
      transcript: result.text || "",
    });
  } catch (err) {
    return jsonResponse({ error: String(err) }, 500);
  }
});
