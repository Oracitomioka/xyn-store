import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "site");
const files = ["index.html", "styles.css", "app.js", "supabase-config.js", "xyn-logo.jpg"];
const supabaseUrl = process.env.SUPABASE_URL?.trim() || "";
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || "";
const pixPhoneKey = process.env.PIX_PHONE_KEY?.trim() || "";

if (Boolean(supabaseUrl) !== Boolean(publishableKey)) {
  throw new Error("Set both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, or leave both unset for an unconfigured preview.");
}

if (supabaseUrl && !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(supabaseUrl)) {
  throw new Error("SUPABASE_URL must be an HTTPS Supabase project URL.");
}

function isPublicSupabaseKey(value) {
  if (value.startsWith("sb_publishable_")) return true;
  const segments = value.split(".");
  if (segments.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(segments[1], "base64url").toString("utf8"));
    return payload.role === "anon";
  } catch {
    return false;
  }
}

if (publishableKey && !isPublicSupabaseKey(publishableKey)) {
  throw new Error("SUPABASE_PUBLISHABLE_KEY must be an sb_publishable_ key or a legacy anon JWT, never a service-role/secret key.");
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of files) {
  await cp(path.join(root, file), path.join(output, file));
}

if (supabaseUrl && publishableKey) {
  const configPath = path.join(output, "supabase-config.js");
  const config = `// Public browser configuration only. Secrets belong in Supabase Edge Function secrets.\nwindow.XYN_SUPABASE_CONFIG = ${JSON.stringify({
    url: supabaseUrl.replace(/\/+$/, ""),
    publishableKey,
    pixPhoneKey,
  }, null, 2)};\n`;
  await writeFile(configPath, config, "utf8");
}

console.log(`Built ${files.length} static files into site/${supabaseUrl ? " with public Supabase configuration" : " with setup placeholders"}.`);
