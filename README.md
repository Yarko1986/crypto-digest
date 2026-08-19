# Crypto Digest — codzienny mailowy raport z rynku crypto

Zbiera dane z: CoinGecko (trending + top gainers), Reddit (r/CryptoCurrency,
r/CryptoMoonShots, r/altcoin), wybranych kanałów Telegram (publiczny podgląd,
bez logowania) i newsów RSS (CoinDesk, Cointelegraph, The Block, PANews —
azjatycki rynek). Wszystko wrzuca do Claude (Anthropic API), który robi
zwięzłe podsumowanie po polsku, i wysyła je mailem przez Resend.

Uruchamia się automatycznie raz dziennie przez Vercel Cron.

## Krok 1 — załóż konta (jeśli nie masz)

1. **Anthropic API** — console.anthropic.com → wygeneruj klucz API
   (to płatne per-użycie, ale jeden digest dziennie kosztuje grosze, rzędu
   pojedynczych centów)
2. **Resend** — resend.com → załóż konto (darmowy tier: 100 maili/dzień,
   w zupełności wystarczy). Wygeneruj API key.

## Krok 2 — wrzuć pliki na GitHub

Tak jak robisz to zwykle — nowe repozytorium (np. `crypto-digest`), i przez
przeglądarkę (Add file → Upload files) wgraj wszystkie pliki z tego
folderu, zachowując strukturę:

```
crypto-digest/
├── api/
│   └── digest.js
├── package.json
├── vercel.json
└── .env.example
```

## Krok 3 — połącz z Vercel

1. vercel.com → New Project → Import z Twojego repo GitHub
2. Framework: zostaw "Other" (to nie jest pełny Next.js, tylko funkcje
   serverless — Vercel je rozpozna automatycznie po folderze `api/`)
3. Deploy

## Krok 4 — dodaj zmienne środowiskowe

W panelu projektu na Vercel: **Settings → Environment Variables**, dodaj
(patrz `.env.example`):

- `ANTHROPIC_API_KEY`
- `RESEND_API_KEY`
- `FROM_EMAIL` — na start możesz zostawić `onboarding@resend.dev`
- `TO_EMAIL` — Twój mail
- `TELEGRAM_CHANNELS` — opcjonalnie, lista kanałów po przecinku
- `CRON_SECRET` — opcjonalnie, dowolny losowy ciąg znaków

Po dodaniu zmiennych zrób **Redeploy** (Deployments → ... → Redeploy).

## Krok 5 — harmonogram

Plik `vercel.json` ustawia wysyłkę codziennie o **7:00 UTC** (czyli ok.
9:00 rano czasu polskiego latem / 8:00 zimą). Możesz zmienić godzinę
edytując wartość `schedule` (format cron: minuta godzina dzień miesiąc
dzień-tygodnia).

⚠️ Na darmowym planie Vercel (Hobby) cron może uruchamiać się **maksymalnie
raz dziennie** — to nam akurat pasuje.

## Krok 5b — test BEZ wydawania na Anthropic API

Jeśli chcesz najpierw sprawdzić czy zbieranie danych i wysyłka maila działają,
zanim doładujesz konto Anthropic, wejdź w przeglądarce pod:

```
https://TWOJ-PROJEKT.vercel.app/api/digest?test=1
```

To pominie krok analizy przez Claude i wyśle Ci mailem surowe zebrane dane
(trending coiny, posty z Reddita, wiadomości z Telegrama, nagłówki newsów).
W tym trybie **nie potrzebujesz w ogóle klucza ANTHROPIC_API_KEY** — możesz go
na razie zostawić puste w zmiennych środowiskowych.

Dopiero jak zobaczysz, że wszystko przychodzi poprawnie, dodaj klucz
Anthropic i przetestuj pełny tryb (bez `?test=1`).

## Krok 6 — test ręczny (pełny, z analizą AI)

Zanim poczekasz na cron, możesz od razu przetestować, wchodząc w
przeglądarce pod adres:

```
https://TWOJ-PROJEKT.vercel.app/api/digest
```

(jeśli ustawiłeś `CRON_SECRET`, dodaj `?secret=TWOJ_SEKRET` na końcu).
Powinieneś dostać JSON `{"ok":true,...}` i po chwili mail.

## Co można rozbudować później

- Zapisywanie historii digestów w Supabase (masz już tam konto) — łatwo
  dodać, żeby mieć archiwum i np. wykres "trending tokens w czasie"
  na pograjmy.eu-podobnym froncie
  - dodanie X/Twitter (kosztowne API, ~200$/mies za sensowny dostęp)
- Filtrowanie Telegrama pod konkretne słowa kluczowe zamiast całych kanałów
- Wysyłka też na Telegram/Discord zamiast (lub obok) maila
