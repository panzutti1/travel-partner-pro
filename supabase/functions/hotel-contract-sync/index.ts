import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { driveFile, downloadPdf, readContract } from "../_shared/contractReader.ts";
import { contractPrice } from "../_shared/contractPricing.ts";

const source = "https://drive.google.com/file/d/1rdVBzc_9tjOLNJ3E6JV1Z8T7_qnwvQvH/view";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(async (req) => {
  const token = req.headers.get("x-contract-run");
  if (req.method !== "POST" || !token || !/^[a-f0-9-]{36}$/.test(token)) {
    return new Response(null, { status: 401 });
  }
  const claim = await db.rpc("claim_contract_sync", { token });
  if (claim.error || !claim.data) return new Response(null, { status: 403 });
  let stage = "download";
  try {
    const bytes = await downloadPdf(driveFile(source).download);
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw Error("Invalid PDF");
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0")).join("");
    stage = "parse";
    const snapshot = await readContract(bytes);
    if (!snapshot.rates.length) throw Error("Empty contract");
    const rows = snapshot.rates.map((rate) => ({
      ...rate, price: contractPrice(rate, snapshot.rules),
    }));
    stage = "apply";
    const result = await db.rpc("finish_contract_sync", {
      token, digest, payload: { ...snapshot, rates: rows },
    });
    if (result.error) throw Error(result.error.code + " " + result.error.message);
    return Response.json(result.data);
  } catch {
    await db.rpc("fail_contract_sync", { token });
    return Response.json({ stage }, { status: 502 });
  }
});
