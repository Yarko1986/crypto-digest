// api/digest.js
// Codzienny digest crypto: CoinGecko trending + Reddit + Telegram (public preview) + RSS
// Uruchamiane przez Vercel Cron (patrz vercel.json), raz dziennie.

import Parser from "rss-parser";
import * as cheerio from "cheerio";

const rssParser = new Parser();

// ---------- KONFIGURACJA ŹRÓDEŁ ----------

const RSS_FEEDS = [
  { name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { name: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { name: "The Block", url: "https://www.theblock.co/rss.xml" },
  // Rynek azjatycki (treści częściowo po angielsku / do tłumaczenia przez model)
  { name: "PANews", url: "https://www.panewslab.com/en/rss" },
];

// Kanały Telegram czytane przez publiczny podgląd t.me/s/<nazwa> (bez logowania/API key)
// Dodaj/zmień nazwy kanałów wg uznania w zmiennej środowiskowej TELEGRAM_CHANNELS
// np. "whale_alert_io,cryptorank_io" (bez spacji, oddzielone przecinkami)
const DEFAULT_TELEGRAM_CHANNELS = ["whale_alert_io"];

const REDDIT_SUBS = ["CryptoCurrency", "CryptoMoonShots", "altcoin"];

// ---------- ZBIERANIE DANYCH ----------

async function fetchCoinGeckoTrending() {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/search/trending");
    const data = await res.json();
    const coins = (data.coins || [])
      .slice(0, 10)
      .map((c) => `${c.item.name} (${c.item.symbol}) - rank rynkowy #${c.item.market_cap_rank ?? "brak"}`);
    return coins.join("\n");
  } catch (e) {
    return `[Błąd CoinGecko trending: ${e.message}]`;
  }
}

async function fetchCoinGeckoGainers() {
  try {
    const url =
      "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=percent_change_24h_desc&per_page=15&page=1&price_change_percentage=24h";
    const res = await fetch(url);
    const data = await res.json();
    return data
      .map((c) => `${c.name} (${c.symbol.toUpperCase()}): ${c.price_change_percentage_24h?.toFixed(1)}% / 24h`)
      .join("\n");
  } catch (e) {
    return `[Błąd CoinGecko gainers: ${e.message}]`;
  }
}

async function fetchReddit(sub) {
  try {
    const res = await fetch(`https://www.reddit.com/r/${sub}/top.json?t=day&limit=12`, {
      headers: { "User-Agent": "crypto-digest-bot/1.0" },
    });
    const data = await res.json();
    return data.data.children
      .map((p) => `- [${p.data.score} upvotes] ${p.data.title}`)
      .join("\n");
  } catch (e) {
    return `[Błąd Reddit r/${sub}: ${e.message}]`;
  }
}

async function fetchTelegramChannel(channel) {
  try {
    const res = await fetch(`https://t.me/s/${channel}`);
    const html = await res.text();
    const $ = cheerio.load(html);
    const messages = [];
    $(".tgme_widget_message_text").each((i, el) => {
      if (i < 8) messages.push($(el).text().trim());
    });
    return messages.map((m) => `- ${m}`).join("\n");
  } catch (e) {
    return `[Błąd Telegram @${channel}: ${e.message}]`;
  }
}

async function fetchRss(feed) {
  try {
    const parsed = await rssParser.parseURL(feed.url);
    return parsed.items
      .slice(0, 10)
      .map((i) => `- ${i.title}`)
      .join("\n");
  } catch (e) {
    return `[Błąd RSS ${feed.name}: ${e.message}]`;
  }
}

// ---------- ANALIZA PRZEZ CLAUDE API ----------

async function analyzeWithClaude(rawData) {
  const systemPrompt = `Jesteś analitykiem rynku krypto. Na podstawie surowych danych (trending coiny, top gainers, posty z Reddita, wiadomości Telegram, nagłówki newsów) przygotuj ZWIĘZŁY dzienny digest po polsku, w formacie:

## 🔥 O czym dziś głośno
(3-5 punktów - konkretne tokeny/projekty/wydarzenia)

## 📈 Trendy / kategorie na fali
(np. RWA, DePIN, AI-crypto, memecoiny - co się przebija, nie pojedyncze coiny tylko kategorie)

## 🌏 Rynek azjatycki
(jeśli dane to pokazują - inaczej pomiń sekcję)

## ⚠️ Uwaga / szum
(rzeczy które wyglądają na pompowanie/hype bez pokrycia - krótkie ostrzeżenie)

## 🧭 Na co warto zwrócić uwagę
2-4 zdania z Twoją obserwacją co z powyższych danych wynika - które tokeny/kategorie
zyskują realny impet (nie tylko hype), a które wyglądają na przegrzane lub ryzykowne.
Formułuj to jako obserwacje i pytania do przemyślenia, NIE jako rekomendacje kupna/
sprzedaży (np. "warto sprawdzić czy X ma fundamenty pod ten wzrost" zamiast "kupuj X").
Zakończ jednym zdaniem zastrzeżenia: że to nie jest porada inwestycyjna, tylko
automatyczne zestawienie publicznych danych.

Bądź konkretny, unikaj ogólników typu "rynek jest zmienny". Maks. 400 słów całości.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 1500,
      system: systemPrompt,
      messages: [{ role: "user", content: rawData }],
    }),
  });

  const data = await response.json();
  if (data.error) throw new Error(JSON.stringify(data.error));
  return data.content.map((b) => b.text || "").join("\n");
}

// ---------- WYSYŁKA MAILA (Resend) ----------

async function sendEmail(htmlBody) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL,
      to: process.env.TO_EMAIL,
      subject: `Crypto Digest - ${new Date().toLocaleDateString("pl-PL")}`,
      html: htmlBody,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(data));
  return data;
}

// ---------- HANDLER ----------

export default async function handler(req, res) {
  // Prosta ochrona: Vercel Cron woła z nagłówkiem, ale dodatkowo można wymagać sekretu w query
  if (process.env.CRON_SECRET && req.query.secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const telegramChannels = (process.env.TELEGRAM_CHANNELS || DEFAULT_TELEGRAM_CHANNELS.join(","))
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const [trending, gainers, redditResults, telegramResults, rssResults] = await Promise.all([
      fetchCoinGeckoTrending(),
      fetchCoinGeckoGainers(),
      Promise.all(REDDIT_SUBS.map((s) => fetchReddit(s))),
      Promise.all(telegramChannels.map((c) => fetchTelegramChannel(c))),
      Promise.all(RSS_FEEDS.map((f) => fetchRss(f))),
    ]);

    const rawData = `
=== COINGECKO TRENDING (najczęściej wyszukiwane) ===
${trending}

=== TOP GAINERS 24H ===
${gainers}

=== REDDIT - TOP POSTY DNIA ===
${REDDIT_SUBS.map((s, i) => `-- r/${s} --\n${redditResults[i]}`).join("\n\n")}

=== TELEGRAM - WYBRANE KANAŁY ===
${telegramChannels.map((c, i) => `-- @${c} --\n${telegramResults[i]}`).join("\n\n")}

=== NEWSY (RSS) ===
${RSS_FEEDS.map((f, i) => `-- ${f.name} --\n${rssResults[i]}`).join("\n\n")}
    `.trim();

    // TRYB TESTOWY: jeśli ustawisz zmienną środowiskową SKIP_AI=true (albo dodasz
    // ?test=1 do URL), pomijamy krok Claude API i wysyłamy surowe zebrane dane.
    // Dzięki temu możesz sprawdzić czy źródła (CoinGecko/Reddit/Telegram/RSS) i mail
    // działają, zanim doładujesz konto Anthropic.
    const skipAi = process.env.SKIP_AI === "true" || req.query.test === "1";

    const digest = skipAi
      ? `[TRYB TESTOWY - bez analizy AI, surowe dane]\n\n${rawData}`
      : await analyzeWithClaude(rawData);

    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;line-height:1.6;">
      <h2>Crypto Digest — ${new Date().toLocaleDateString("pl-PL")}${skipAi ? " (TRYB TESTOWY)" : ""}</h2>
      <pre style="white-space:pre-wrap;font-family:Arial,sans-serif;">${digest}</pre>
      <hr style="margin-top:30px;">
      <p style="color:#888;font-size:12px;">Automatyczny digest. Źródła: CoinGecko, Reddit, Telegram, RSS.</p>
    </div>`;

    await sendEmail(html);

    return res.status(200).json({ ok: true, sentAt: new Date().toISOString() });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message });
  }
}
