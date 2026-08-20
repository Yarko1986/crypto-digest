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
  // Rynek tradycyjny: newsy giełdowe USA i Polska (kontekst dla ruchów indeksów)
  { name: "Reuters Business", url: "https://feeds.reuters.com/reuters/businessNews" },
  { name: "Bankier.pl", url: "https://www.bankier.pl/rss/wiadomosci.xml" },
];

// Kanały Telegram czytane przez publiczny podgląd t.me/s/<nazwa> (bez logowania/API key)
// Dodaj/zmień nazwy kanałów wg uznania w zmiennej środowiskowej TELEGRAM_CHANNELS
// np. "whale_alert_io,cryptorank_io" (bez spacji, oddzielone przecinkami)
const DEFAULT_TELEGRAM_CHANNELS = ["whale_alert_io"];

const REDDIT_SUBS = ["CryptoCurrency", "CryptoMoonShots", "altcoin"];

// Indeksy giełdowe: USA (S&P 500, Dow Jones, Nasdaq) + Polska (WIG20)
// Źródło: Yahoo Finance (publiczny endpoint, bez klucza API)
const STOCK_INDICES = [
  { symbol: "^GSPC", name: "S&P 500 (USA)" },
  { symbol: "^DJI", name: "Dow Jones (USA)" },
  { symbol: "^IXIC", name: "Nasdaq Composite (USA)" },
  { symbol: "WIG20.WA", name: "WIG20 (Polska)" },
];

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

async function fetchStockIndices() {
  try {
    const symbols = STOCK_INDICES.map((i) => i.symbol).join(",");
    const res = await fetch(
      `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbols)}`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    const data = await res.json();
    const quotes = data?.quoteResponse?.result || [];
    return STOCK_INDICES.map((idx) => {
      const q = quotes.find((x) => x.symbol === idx.symbol);
      if (!q) return `${idx.name}: [brak danych]`;
      const pct = q.regularMarketChangePercent?.toFixed(2);
      return `${idx.name}: ${q.regularMarketPrice} (${pct > 0 ? "+" : ""}${pct}%)`;
    }).join("\n");
  } catch (e) {
    return `[Błąd danych giełdowych: ${e.message}]`;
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

## 💹 Rynek tradycyjny (USA + Polska)
2-4 zdania o dzisiejszych ruchach S&P 500, Dow Jones, Nasdaq i WIG20 - podaj konkretne
wartości % zmian z danych, i jeśli newsy (Reuters Business, Bankier.pl) wskazują na
konkretną przyczynę (dane makro, decyzja Fed/RPP, wyniki spółek, geopolityka) - podaj ją.
Jeśli newsy wspominają o konkretnych spółkach z dużym ruchem (USA lub GPW) - wymień je.

## 🧭 Na co warto zwrócić uwagę
2-4 zdania z konkretną, praktyczną obserwacją co z powyższych danych wynika. Nazywaj
wprost konkretne tokeny/aktywa i kierunek: które zyskują realny impet i mogą uzasadniać
zwiększenie ekspozycji, które wyglądają na przegrzane/ryzykowne i mogą uzasadniać
zmniejszenie pozycji lub realizację zysków. Używaj sformułowań typu "warto rozważyć
zwiększenie ekspozycji na X" / "warto rozważyć redukcję pozycji w Y" / "Z wygląda na
kandydata do realizacji zysków" - konkretnie i wprost, ale jako sugestię do przemyślenia,
NIE jako polecenie kupna/sprzedaży. Zakończ jednym zdaniem: że to nie jest porada
inwestycyjna, tylko automatyczne zestawienie publicznych danych, a decyzje inwestycyjne
należy podejmować na własną odpowiedzialność.

Bądź konkretny, unikaj ogólników typu "rynek jest zmienny". Maks. 500 słów całości.`;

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

// ---------- OCHRONA PRZED DUPLIKATAMI ----------
// Jeśli funkcja zostanie wywołana kilka razy z rzędu (np. przez retry Vercela przy
// przekroczeniu czasu), ten mechanizm blokuje wysyłkę drugiego maila w ciągu 20 minut.
// Wymaga (opcjonalnie) darmowej bazy Upstash Redis - zmienne UPSTASH_REDIS_REST_URL
// i UPSTASH_REDIS_REST_TOKEN. Jeśli nie są ustawione, blokada jest po prostu pomijana
// (nic się nie psuje, tylko nie ma ochrony przed duplikatami).

async function isDuplicateRun() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return false; // brak konfiguracji -> nie blokujemy

  try {
    const getRes = await fetch(`${url}/get/crypto_digest_last_sent`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const getData = await getRes.json();

    if (getData?.result) {
      const lastSent = parseInt(getData.result, 10);
      const minutesSince = (Date.now() - lastSent) / 60000;
      if (minutesSince < 20) return true; // był już wysłany niedawno -> blokuj
    }

    // Zapisz znacznik czasu tego uruchomienia, wygasa po 30 minutach
    await fetch(`${url}/set/crypto_digest_last_sent/${Date.now()}?EX=1800`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return false;
  } catch (e) {
    return false; // błąd komunikacji z bazą -> nie blokujemy wysyłki
  }
}

// ---------- HANDLER ----------

export default async function handler(req, res) {
  // Prosta ochrona: Vercel Cron woła z nagłówkiem, ale dodatkowo można wymagać sekretu w query
  if (process.env.CRON_SECRET && req.query.secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    // Sprawdź czy to nie jest duplikat (np. retry Vercela) - jeśli tak, przerwij od razu
    // zanim zaczniemy zbierać dane i płacić za Anthropic API
    if (await isDuplicateRun()) {
      return res.status(200).json({ ok: true, skipped: true, reason: "duplicate run within 20 minutes" });
    }

    const telegramChannels = (process.env.TELEGRAM_CHANNELS || DEFAULT_TELEGRAM_CHANNELS.join(","))
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const [trending, gainers, redditResults, telegramResults, rssResults, stockIndices] = await Promise.all([
      fetchCoinGeckoTrending(),
      fetchCoinGeckoGainers(),
      Promise.all(REDDIT_SUBS.map((s) => fetchReddit(s))),
      Promise.all(telegramChannels.map((c) => fetchTelegramChannel(c))),
      Promise.all(RSS_FEEDS.map((f) => fetchRss(f))),
      fetchStockIndices(),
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

=== RYNEK TRADYCYJNY - INDEKSY (USA + Polska) ===
${stockIndices}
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
