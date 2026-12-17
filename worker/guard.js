// 2026-11-25 店主要求：不让别人爬取网站。先挡掉 AI 爬虫、抓数据工具和无头浏览器，其余请求照常交给静态文件。
// 搜索引擎（Google、Bing 等）和社交分享预览（WhatsApp、Facebook、Telegram 等）照常放行，不然顾客搜不到、分享不出预览。
const BAD = /(GPTBot|ChatGPT-User|OAI-SearchBot|CCBot|ClaudeBot|Claude-Web|anthropic-ai|Google-Extended|PerplexityBot|Perplexity-User|Bytespider|Amazonbot|Applebot-Extended|meta-externalagent|meta-externalfetcher|FacebookBot|cohere-ai|cohere-training|Diffbot|ImagesiftBot|omgili|Timpibot|YouBot|AI2Bot|Ai2Bot-Dolma|PanguBot|Kangaroo Bot|Scrapy|python-requests|python-urllib|aiohttp|httpx|Go-http-client|curl\/|Wget|libwww-perl|okhttp|node-fetch|axios|HeadlessChrome|PhantomJS|AhrefsBot|SemrushBot|MJ12bot|DotBot|DataForSeoBot|PetalBot|BLEXBot|serpstatbot|SeekportBot|Barkrowler|magpie-crawler|webzio|img2dataset|Screaming Frog|HTTrack|SiteSucker|WebCopier|Offline Explorer|Teleport)/i;
// 2026-11-28 店主：自己和勾了「AI 爬取和截图」权限的员工，用后台给的专用链接（?hfai=…）打开后，AI 工具和无头浏览器也能爬取、截图。
// 通行码存在数据库 ai_pass，只能用 ai_pass_ok() 核对；员工被取消权限或被移除，通行码马上失效。核对结果缓存 5 分钟。
const SB_URL = "https://hojqzzkhjsqceoepgeub.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhvanF6emtoanNxY2VvZXBnZXViIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ4NDQyMzAsImV4cCI6MjExMDQyMDIzMH0.XCpIGiZ387C-UOcBUpteFOwrlOUt55PigoSPerOJrck"; // 公开的 anon key（网页本身也带着），只能调用公开的函数
async function passOK(t) {
  if (!/^[0-9a-f]{32,64}$/.test(t || "")) return false;
  const cache = caches.default, key = new Request("https://aipass.holofen/" + t);
  const hit = await cache.match(key);
  if (hit) return (await hit.text()) === "1";
  let ok = false;
  try {
    const r = await fetch(SB_URL + "/rest/v1/rpc/ai_pass_ok", { method: "POST", headers: { apikey: SB_KEY, authorization: "Bearer " + SB_KEY, "content-type": "application/json" }, body: JSON.stringify({ t }) });
    ok = r.ok && (await r.json()) === true;
  } catch (_) { ok = false; }
  await cache.put(key, new Response(ok ? "1" : "0", { headers: { "cache-control": "max-age=300" } }));
  return ok;
}

// 2026-12-03 店主要「网站容易在 Google 或任何搜索引擎搜到」。网站本身用 #p/… 这种网址，Google 不会把 # 后面当成不同的页，
// 所以给每件在卖的商品和每个系列一个真正的网址：/p/<商品编号>、/set/<系列>。打开时仍然是同一个网站（index.html），
// 只是在 <head> 换上这件商品的标题、描述、图片和结构化资料（Product / Offer），另加一段给不跑 JS 的搜索引擎看的文字；
// 网页一开就把网址换回 /#p/…，顾客看到的跟平常一样。价格、上下架、改过的名字按后台 site/catalog 即时算（缓存 10 分钟）。
const ORIGIN_FALLBACK = "https://holofen-shop.eldrolee.workers.dev";
const SITE = "Holofen";
async function seoData(env, origin) {
  const r = await env.ASSETS.fetch(new Request(origin + "/seo/data.json"));
  return r.ok ? r.json() : { P: [], S: [] };
}
async function liveCat() {
  const cache = caches.default, key = new Request("https://seo.holofen/catalog");
  const hit = await cache.match(key);
  if (hit) { try { return await hit.json(); } catch (_) {} }
  let cat = { items: {} };
  try {
    const r = await fetch(SB_URL + "/rest/v1/docs?col=eq.site&id=eq.catalog&select=data", { headers: { apikey: SB_KEY, authorization: "Bearer " + SB_KEY } });
    if (r.ok) { const j = await r.json(); if (j && j[0] && j[0].data) cat = j[0].data; }
  } catch (_) {}
  await cache.put(key, new Response(JSON.stringify(cat), { headers: { "content-type": "application/json", "cache-control": "max-age=60" } }));
  return cat;
}
// 跟网站 listed() 一样：后台有设上下架就照设；没设过的，盒装默认上架、单卡默认下架；没有售价的不算在卖
function liveProducts(D, cat) {
  const items = (cat && cat.items) || {};
  return D.P.map(p => {
    const x = Object.prototype.hasOwnProperty.call(items, p.id) && items[p.id] && typeof items[p.id] === "object" ? items[p.id] : {};
    const q = { ...p };
    const pr = Number(x.price); if (isFinite(pr) && pr >= 0 && x.price !== "" && x.price != null) q.p = Math.round(pr * 100) / 100;
    if (typeof x.n === "string" && x.n.trim()) q.n = x.n.trim().slice(0, 120);
    if (typeof x.zh === "string") q.zh = x.zh.slice(0, 120);
    if (typeof x.desc === "string" && x.desc.trim()) q.desc = x.desc.trim().slice(0, 600);
    if (typeof x.photo === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(x.photo)) q.photo = x.photo;
    const st = Number(x.stock); if (x.stock != null && isFinite(st)) q.stock = Math.max(0, Math.round(st));
    if (typeof x.pre === "string" && /^\d{4}-\d{2}$/.test(x.pre)) q.pre = x.pre;
    if (typeof x.packs === "number" && x.packs >= 0) q.k = x.packs;
    if (typeof x.rd === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(x.rd)) q.d = x.rd;
    q.on = !x.hidden && x.stage !== "draft" && q.p > 0 && (typeof x.off === "boolean" ? !x.off : (p.c !== "single" && !p.z));
    return q;
  });
}
const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const jsonLD = o => JSON.stringify(o).replace(/</g, "\\u003c");
const pImg = (q, origin) => q.photo ? SB_URL + "/storage/v1/object/public/photos/" + encodeURIComponent(q.photo) : /^https?:/.test(q.img) ? q.img : origin + "/" + q.img;
const pTitle = q => `${q.s} ${q.n}${q.le ? ` (${q.le})` : ""}`;
const pZh = q => `${q.s} ${q.zh || q.n}${q.lz ? `（${q.lz}）` : ""}`;
const rmTxt = n => "RM" + Number(n).toFixed(2);
function avail(q) { return q.pre ? "https://schema.org/PreOrder" : q.stock === 0 ? "https://schema.org/OutOfStock" : q.stock > 0 ? "https://schema.org/InStock" : null; }
function seoPage(index, head, body) {
  return new HTMLRewriter()
    // index.html 没写 <head>/<body> 标签（浏览器自动补），所以挂在 <title> 和 <main> 上
    .on("title", { element(e) { e.before('<base href="/">', { html: true }); e.setInnerContent(head.title); e.after(head.extra, { html: true }); } })
    .on('meta[name="description"]', { element(e) { e.setAttribute("content", head.desc); } })
    .on('meta[property="og:title"]', { element(e) { e.setAttribute("content", head.title); } })
    .on('meta[property="og:description"]', { element(e) { e.setAttribute("content", head.desc); } })
    .on('meta[property="og:image"]', { element(e) { if (head.img) e.setAttribute("content", head.img); } })
    .on('meta[property="og:type"]', { element(e) { if (head.type) e.setAttribute("content", head.type); } })
    .on('link[rel="canonical"]', { element(e) { e.remove(); } })
    .on('meta[property="og:url"]', { element(e) { e.remove(); } })
    .on('script[type="application/ld+json"]', { element(e) { e.remove(); } })
    .on("main", { element(e) { e.before(body, { html: true }); } })
    .transform(index);
}
const PRE_CSS = '<style>.seo-pre{max-width:880px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif;color:#14254a}.seo-pre img{max-width:240px;height:auto}.seo-pre ul{padding-left:18px}</style>';
async function seoRoute(request, env, url) {
  const origin = url.origin || ORIGIN_FALLBACK;
  let m = /^\/p\/([A-Za-z0-9-]{1,40})\/?$/.exec(url.pathname), ms = /^\/set\/([^/.]{1,80})\/?$/.exec(url.pathname);
  if (!m && !ms && url.pathname !== "/sitemap.xml") return null;
  const D = await seoData(env, origin), Q = liveProducts(D, await liveCat()), on = Q.filter(q => q.on);
  if (url.pathname === "/sitemap.xml") {
    const sets = [...new Set(on.map(q => q.s).filter(Boolean))];
    const u = (loc, lm, pr) => `<url><loc>${esc(loc)}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ""}${pr ? `<priority>${pr}</priority>` : ""}</url>`;
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      u(origin + "/", D.at, "1.0") + sets.map(s => u(origin + "/set/" + encodeURIComponent(s), D.at, "0.8")).join("") + on.map(q => u(origin + "/p/" + q.id, D.at, "0.7")).join("") + "</urlset>";
    return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
  }
  const index = await env.ASSETS.fetch(new Request(origin + "/"));
  if (m) {
    const q = Q.find(x => x.id === m[1]);
    if (!q || !q.on) return Response.redirect(origin + "/#shop", 302);
    const img = pImg(q, origin), canon = origin + "/p/" + q.id, a = avail(q);
    const title = `${pZh(q)} | ${pTitle(q)} | ${SITE}`;
    const desc = `${pZh(q)}${q.cz && !(q.zh || "").includes(q.cz.slice(0, 2)) ? "，" + q.cz : ""}${q.k ? `，每盒 ${q.k} 包` : ""}，${rmTxt(q.p)}。${pTitle(q)} at ${rmTxt(q.p)}. ${SITE} 马来西亚宝可梦卡牌店，寄马来西亚、新加坡和中国。`.slice(0, 300);
    const ld = { "@context": "https://schema.org", "@graph": [
      { "@type": "Product", name: pTitle(q), alternateName: pZh(q), image: [img], sku: q.id, category: q.ce || undefined, brand: { "@type": "Brand", name: "Pokémon TCG" }, description: q.desc || desc, releaseDate: q.d || undefined,
        offers: { "@type": "Offer", url: canon, priceCurrency: "MYR", price: q.p.toFixed(2), availability: a || undefined, itemCondition: "https://schema.org/NewCondition", seller: { "@type": "Organization", name: SITE } } },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: SITE, item: origin + "/" }, { "@type": "ListItem", position: 2, name: q.s, item: origin + "/set/" + encodeURIComponent(q.s) }, { "@type": "ListItem", position: 3, name: pTitle(q), item: canon }] }] };
    const more = on.filter(x => x.s === q.s && x.id !== q.id).slice(0, 12);
    const extra = `<link rel="canonical" href="${esc(canon)}"><meta property="og:url" content="${esc(canon)}"><script type="application/ld+json">${jsonLD(ld)}</script>${PRE_CSS}`;
    const body = `<article class="seo-pre"><h1>${esc(pZh(q))}</h1><p>${esc(pTitle(q))}</p><img src="${esc(img)}" alt="${esc(pTitle(q))}" width="240"><p>${esc(rmTxt(q.p))}${q.cz ? " · " + esc(q.cz) : ""}${q.lz ? " · " + esc(q.lz) : ""}${q.k ? ` · 每盒 ${q.k} 包` : ""}${q.d ? " · 发售 " + esc(q.d) : ""}</p>${q.desc ? `<p>${esc(q.desc)}</p>` : ""}<p><a href="/#p/${esc(q.id)}">在 ${SITE} 商店查看和购买</a> · <a href="/set/${esc(encodeURIComponent(q.s))}">${esc(q.s)} 系列全部商品</a></p>${more.length ? `<ul>${more.map(x => `<li><a href="/p/${x.id}">${esc(pZh(x))}</a> ${esc(rmTxt(x.p))}</li>`).join("")}</ul>` : ""}</article>`;
    return htmlOut(seoPage(index, { title, desc, img, type: "product", extra }, body));
  }
  let key = ""; try { key = decodeURIComponent(ms[1]); } catch (_) { return null; }
  const list = on.filter(q => q.s === key), si = (D.S || []).find(s => s.k === key);
  if (!list.length) return Response.redirect(origin + "/#shop", 302);
  const canon = origin + "/set/" + encodeURIComponent(key), lo = Math.min(...list.map(q => q.p));
  const title = `${key} 宝可梦卡盒装和补充包 | ${key} Pokémon TCG | ${SITE}`;
  const desc = `${key} 系列在 ${SITE} 的 ${list.length} 件商品，${rmTxt(lo)} 起${si && si.d ? `，${si.d} 发售` : ""}。Pokémon TCG ${key} sealed products from ${rmTxt(lo)}, shipped from Malaysia.`;
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", name: title, url: canon, mainEntity: { "@type": "ItemList", numberOfItems: list.length, itemListElement: list.map((q, i) => ({ "@type": "ListItem", position: i + 1, url: origin + "/p/" + q.id, name: pTitle(q) })) } },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: SITE, item: origin + "/" }, { "@type": "ListItem", position: 2, name: key, item: canon }] }] };
  const img = si && si.logo ? origin + "/" + si.logo : pImg(list[0], origin);
  const extra = `<link rel="canonical" href="${esc(canon)}"><meta property="og:url" content="${esc(canon)}"><script type="application/ld+json">${jsonLD(ld)}</script>${PRE_CSS}`;
  const body = `<section class="seo-pre"><h1>${esc(key)}</h1><p>${esc(desc)}</p><ul>${list.map(q => `<li><a href="/p/${q.id}">${esc(pZh(q))}</a> · ${esc(pTitle(q))} · ${esc(rmTxt(q.p))}</li>`).join("")}</ul><p><a href="/#set/${esc(encodeURIComponent(key))}">在 ${SITE} 查看这个系列</a></p></section>`;
  return htmlOut(seoPage(index, { title, desc, img, type: "website", extra }, body));
}
function htmlOut(res) { const h = new Headers(res.headers); h.set("content-type", "text/html; charset=utf-8"); h.set("cache-control", "no-cache"); return new Response(res.body, { status: 200, headers: h }); }
function cookieTok(req) { const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)hfai=([0-9a-f]{32,64})/); return m ? m[1] : ""; }
export default {
  async fetch(request, env) {
    const ua = request.headers.get("user-agent") || "";
    const url = new URL(request.url), qTok = url.searchParams.get("hfai") || "", tok = qTok || cookieTok(request);
    const pass = tok ? await passOK(tok) : false;
    if (pass && url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
    if (!pass && (!ua || BAD.test(ua))) {
      return new Response("Forbidden", { status: 403, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex, noai, noimageai" } });
    }
    // 搜索引擎专用的数据文件不直接给外面读
    if (url.pathname.startsWith("/seo/")) return new Response("Not found", { status: 404 });
    let res = null;
    try { res = await seoRoute(request, env, url); } catch (_) { res = null; }
    if (!res) res = await env.ASSETS.fetch(request);
    const h = new Headers(res.headers);
    if (!pass) h.set("X-Robots-Tag", "noai, noimageai");
    if (pass && qTok) h.append("Set-Cookie", "hfai=" + qTok + "; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax");
    if (tok && !pass && cookieTok(request)) h.append("Set-Cookie", "hfai=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax");
    // 2026-11-25 店主要求「不要给骇客有入侵的机会」：加上常见的安全标头。
    // 2026-12-17 第34期：手机和电脑要看到同一份商品。网页和没加版本号的 .js（data.js、prices2.js 等）每次都向服务器确认有没有新版（no-cache 会用 ETag，没变就不重下）
    { const ct = h.get("content-type") || ""; if (ct.includes("text/html") || (/\.js$/.test(url.pathname) && !url.pathname.startsWith("/vendor/"))) h.set("Cache-Control", "no-cache"); }
    h.set("X-Content-Type-Options", "nosniff");
    h.set("X-Frame-Options", "DENY");
    h.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; upgrade-insecure-requests");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
    h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    h.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
};
