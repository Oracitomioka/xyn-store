import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildScript = path.join(root, "scripts", "build-site.mjs");

async function buildWith(env) {
  execFileSync(process.execPath, [buildScript], {
    cwd: root,
    env: {
      ...process.env,
      SUPABASE_URL: "",
      SUPABASE_PUBLISHABLE_KEY: "",
      PIX_PHONE_KEY: "",
      ...env,
    },
    stdio: "pipe",
  });
  const config = await readFile(path.join(root, "site", "supabase-config.js"), "utf8");
  const files = await Promise.all(["index.html", "styles.css", "app.js", "xyn-logo.jpg"].map((file) =>
    readFile(path.join(root, "site", file))
  ));
  return { config, files };
}

after(async () => rm(path.join(root, "site"), { recursive: true, force: true }));

test("builds a static preview with placeholders and no secrets", async () => {
  const { config, files } = await buildWith({});
  assert.match(config, /YOUR_PROJECT_REF/);
  assert.match(config, /YOUR_SUPABASE_PUBLISHABLE_KEY/);
  assert.equal(files.length, 4);
});

test("injects only a Supabase publishable key into the static build", async () => {
  const { config } = await buildWith({
    SUPABASE_URL: "https://example-ref.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_public_test_key",
    PIX_PHONE_KEY: "phone-key-test-value",
  });
  assert.match(config, /example-ref\.supabase\.co/);
  assert.match(config, /sb_publishable_public_test_key/);
  assert.match(config, /phone-key-test-value/);
});

test("rejects a secret/service-role key from the Pages configuration", () => {
  assert.throws(() => execFileSync(process.execPath, [buildScript], {
    cwd: root,
    env: {
      ...process.env,
      SUPABASE_URL: "https://example-ref.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_secret_do_not_publish",
    },
    stdio: "pipe",
  }));
});

test("requires both public configuration values together", () => {
  assert.throws(() => execFileSync(process.execPath, [buildScript], {
    cwd: root,
    env: {
      ...process.env,
      SUPABASE_URL: "https://example-ref.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "",
    },
    stdio: "pipe",
  }));
});

test("the frontend no longer seeds or reads the browser-only demo administrator", async () => {
  const app = await readFile(path.join(root, "app.js"), "utf8");
  assert.match(app, /localStorage\.removeItem\("xyn_accounts"\)/);
  assert.match(app, /localStorage\.removeItem\("xyn_session"\)/);
  assert.doesNotMatch(app, /Admin123|admin@xyn\.store|seedDemoAccounts|getAccounts\(\)/);
});

test("manual PIX checkout never grants access from the customer payment request", async () => {
  const app = await readFile(path.join(root, "app.js"), "utf8");
  const migration = await readFile(
    path.join(root, "supabase", "migrations", "20261216000000_storefront.sql"),
    "utf8",
  );
  const manualConfirmation = migration.slice(
    migration.indexOf("create or replace function public.confirm_manual_pix_payment"),
  );
  assert.match(app, /request_manual_pix_confirmation/);
  assert.match(app, /confirm_manual_pix_payment/);
  assert.match(migration, /where id = p_order_id and user_id = v_user_id/);
  assert.match(manualConfirmation, /if v_admin_id is null or not public\.is_store_admin\(\)/);
  assert.match(manualConfirmation, /revoke all on function public\.confirm_manual_pix_payment\(uuid\) from public, anon/);
  assert.match(manualConfirmation, /grant execute on function public\.confirm_manual_pix_payment\(uuid\) to authenticated/);
  assert.match(manualConfirmation, /on conflict \(order_item_id\) do nothing/);
  assert.doesNotMatch(app, /mercadopago|create-pix-payment|order-status/);
});
