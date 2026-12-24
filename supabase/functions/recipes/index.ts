// recipes — find more recipes for Everyday (signed-in users only).
//   { action: 'search', q }   → search TheMealDB (free recipe database) by name, or by main ingredient
//   { action: 'import', url } → read a recipe from almost any recipe website (uses the site's schema.org Recipe data)
//   { action: 'link', url }   → name, price and picture of any page (for Buy later quick add)
import { createClient } from "npm:@supabase/supabase-js@2";

function secretKey(): string {
  try {
    const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    if (k) return k;
  } catch { /* fall through */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false } });
const MEALDB = "https://www.themealdb.com/api/json/v1/1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function allowed(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token) {
    const { data, error } = await admin.auth.getUser(token);
    if (!error && data.user) return true;
  }
  const cron = req.headers.get("x-cron-secret");
  if (cron) {
    const { data } = await admin.from("app_secrets").select("value").eq("name", "cron_secret").maybeSingle();
    return !!data && data.value === cron;
  }
  return false;
}

async function getJSON(url: string, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// ---- TheMealDB --------------------------------------------------------------------
const TYPE: Record<string, string> = { Breakfast: "Breakfast", Dessert: "Snack", Starter: "Lunch", Side: "Lunch" };
// deno-lint-ignore no-explicit-any
function fromMealDB(m: any) {
  const ingredients: string[] = [];
  for (let i = 1; i <= 20; i++) {
    const ing = (m[`strIngredient${i}`] ?? "").trim();
    const meas = (m[`strMeasure${i}`] ?? "").trim();
    if (ing) ingredients.push(meas ? `${meas} ${ing}` : ing);
  }
  const steps = String(m.strInstructions ?? "")
    .split(/\r?\n+/).map((s) => s.replace(/^\s*(step\s*)?\d+[.):]?\s*/i, "").trim())
    .filter((s) => s.length > 3);
  return {
    source: "mealdb", sourceId: m.idMeal, name: m.strMeal, type: TYPE[m.strCategory] ?? "Dinner",
    category: m.strCategory ?? "", cuisine: m.strArea ?? "", image: m.strMealThumb ?? "",
    url: m.strSource || `https://www.themealdb.com/meal/${m.idMeal}`, video: m.strYoutube ?? "",
    ingredients, steps, tags: [m.strArea, m.strCategory].filter(Boolean),
  };
}

async function search(q: string) {
  q = q.trim().slice(0, 60);
  if (q.length < 2) return [];
  const byName = await getJSON(`${MEALDB}/search.php?s=${encodeURIComponent(q)}`);
  // deno-lint-ignore no-explicit-any
  let meals: any[] = byName?.meals ?? [];
  if (meals.length < 6) {
    // also try it as a main ingredient ("chicken", "beef", "salmon"...)
    const byIng = await getJSON(`${MEALDB}/filter.php?i=${encodeURIComponent(q.replace(/\s+/g, "_"))}`).catch(() => null);
    const ids = (byIng?.meals ?? []).map((m: { idMeal: string }) => m.idMeal)
      .filter((id: string) => !meals.some((x) => x.idMeal === id)).slice(0, 12 - meals.length);
    const full = await Promise.all(ids.map((id: string) => getJSON(`${MEALDB}/lookup.php?i=${id}`).then((r) => r?.meals?.[0]).catch(() => null)));
    meals = meals.concat(full.filter(Boolean));
  }
  return meals.slice(0, 24).map(fromMealDB);
}

// ---- import from any recipe website (schema.org/Recipe JSON-LD) ---------------------
function blockedHost(h: string) {
  h = h.toLowerCase();
  return h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".supabase.co") ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.includes(":") || /^\d+$/.test(h);
}
// deno-lint-ignore no-explicit-any
const asArray = (x: any) => (Array.isArray(x) ? x : x == null ? [] : [x]);
// deno-lint-ignore no-explicit-any
function findRecipe(node: any): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findRecipe(n); if (r) return r; } return null; }
  const t = asArray(node["@type"]).map(String);
  if (t.some((x) => x.toLowerCase() === "recipe")) return node;
  for (const k of ["@graph", "mainEntity", "itemListElement", "item"]) { const r = findRecipe(node[k]); if (r) return r; }
  return null;
}
const decode = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
  .replace(/&#39;|&#039;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
// deno-lint-ignore no-explicit-any
function stepsOf(x: any): string[] {
  const out: string[] = [];
  for (const s of asArray(x)) {
    if (typeof s === "string") out.push(...s.split(/\r?\n+/));
    else if (s?.itemListElement) out.push(...stepsOf(s.itemListElement));
    else if (s?.text) out.push(s.text);
    else if (s?.name) out.push(s.name);
  }
  return out.map(decode).filter((s) => s.length > 2);
}
function minutes(iso?: string) {
  const m = String(iso ?? "").match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return "";
  const total = (+(m[1] ?? 0)) * 1440 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0));
  return total || "";
}
const num = (x: unknown) => { const n = parseFloat(String(x ?? "").replace(/,/g, "")); return Number.isFinite(n) ? Math.round(n) : ""; };

// ---- page info for Buy later (title, price, image) -------------------------------------------
async function fetchPage(raw: string) {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new Error("That isn't a valid link."); }
  if (!["http:", "https:"].includes(url.protocol) || blockedHost(url.hostname)) throw new Error("That link can't be used.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { redirect: "follow", signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; EverydayLinkReader/1.0)", Accept: "text/html,application/xhtml+xml" } });
    const final = new URL(r.url || url.toString());
    if (blockedHost(final.hostname)) throw new Error("That link can't be used.");
    if (!r.ok) throw new Error(`The site answered with an error (${r.status}).`);
    return { url: final, html: (await r.text()).slice(0, 3_000_000) };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("That site took too long to load.");
    throw e;
  } finally { clearTimeout(timer); }
}
// deno-lint-ignore no-explicit-any
function findProduct(node: any): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findProduct(n); if (r) return r; } return null; }
  const t = asArray(node["@type"]).map((x: unknown) => String(x).toLowerCase());
  if (t.includes("product") || t.includes("productgroup")) return node;
  for (const k of ["@graph", "mainEntity", "itemListElement", "item"]) { const r = findProduct(node[k]); if (r) return r; }
  return null;
}
const money = (n: unknown, cur = "USD") => { const v = parseFloat(String(n ?? "").replace(/[^\d.]/g, "")); return Number.isFinite(v) && v > 0 ? (cur === "USD" ? `$${v.toFixed(2)}` : `${v.toFixed(2)} ${cur}`) : ""; };
async function linkInfo(raw: string) {
  const { url, html } = await fetchPage(raw);
  const meta = (prop: string) => {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, "i");
    const tag = html.match(re)?.[0] ?? "";
    return decode(tag.match(/content=["']([^"']*)["']/i)?.[1] ?? "");
  };
  // deno-lint-ignore no-explicit-any
  let product: any = null;
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { product = findProduct(JSON.parse(m[1].trim())); } catch { /* skip */ }
    if (product) break;
  }
  let price = "";
  if (product) {
    const offers = product.offers ? asArray(product.offers) : asArray(product.hasVariant).flatMap((v: { offers?: unknown }) => asArray(v?.offers));
    const o = offers[0] ?? {};
    const cur = String(o.priceCurrency ?? "USD");
    if (o.lowPrice && o.highPrice && o.lowPrice !== o.highPrice) price = `${money(o.lowPrice, cur)}–${money(o.highPrice, cur)}`;
    else price = money(o.price ?? o.lowPrice, cur);
  }
  if (!price) price = money(meta("product:price:amount") || meta("og:price:amount"), meta("product:price:currency") || "USD");
  const title = decode(String(product?.name ?? "")) || meta("og:title") || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const img = asArray(product?.image)[0];
  return {
    title: title.slice(0, 140), price,
    image: (typeof img === "string" ? img : img?.url) || meta("og:image") || "",
    site: url.hostname.replace(/^www\./, ""), url: url.toString(),
  };
}

async function importUrl(raw: string) {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new Error("That isn't a valid link."); }
  if (!["http:", "https:"].includes(url.protocol) || blockedHost(url.hostname)) throw new Error("That link can't be used.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let html = "";
  try {
    const r = await fetch(url, {
      redirect: "follow", signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; EverydayRecipeImporter/1.0)", Accept: "text/html,application/xhtml+xml" },
    });
    if (!r.ok) throw new Error(r.status === 403 ? "That site blocks recipe importers. Try copying the ingredients in by hand." : `The site answered with an error (${r.status}).`);
    html = (await r.text()).slice(0, 4_000_000);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("That site took too long to load.");
    throw e;
  } finally { clearTimeout(timer); }

  // deno-lint-ignore no-explicit-any
  let recipe: any = null;
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { recipe = findRecipe(JSON.parse(m[1].trim())); } catch { /* skip bad block */ }
    if (recipe) break;
  }
  if (!recipe) throw new Error("Couldn't find a recipe on that page. It works best with a direct link to one recipe.");
  const img = asArray(recipe.image)[0];
  const yieldStr = String(asArray(recipe.recipeYield)[0] ?? "");
  return {
    source: "web", name: decode(String(recipe.name ?? "Recipe")).slice(0, 120),
    ingredients: asArray(recipe.recipeIngredient ?? recipe.ingredients).map((s: unknown) => decode(String(s))).filter(Boolean).slice(0, 60),
    steps: stepsOf(recipe.recipeInstructions).slice(0, 60),
    servings: num(yieldStr.match(/\d+/)?.[0]),
    minutes: minutes(recipe.totalTime) || minutes(recipe.cookTime) || "",
    calories: num(recipe.nutrition?.calories), protein: num(recipe.nutrition?.proteinContent),
    image: typeof img === "string" ? img : img?.url ?? "",
    url: url.toString(), site: url.hostname.replace(/^www\./, ""),
    type: /breakfast/i.test(String(recipe.recipeCategory)) ? "Breakfast" : /snack|dessert|appetizer/i.test(String(recipe.recipeCategory)) ? "Snack" : /lunch|salad|soup|sandwich/i.test(String(recipe.recipeCategory)) ? "Lunch" : "Dinner",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!(await allowed(req))) return json({ error: "Sign in first" }, 401);
  let body: { action?: string; q?: string; url?: string } = {};
  try { body = await req.json(); } catch { /* empty */ }
  try {
    if (body.action === "search") return json({ results: await search(String(body.q ?? "")) });
    if (body.action === "import") return json({ recipe: await importUrl(String(body.url ?? "")) });
    if (body.action === "link") return json({ info: await linkInfo(String(body.url ?? "")) });
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error)?.message ?? "Something went wrong." }, 502);
  }
});

