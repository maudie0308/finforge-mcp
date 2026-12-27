# FinForge MCP — FX, World Bank Macro, Anti-Lookahead Backtesting, SaaS Modeling & Financial ID Validation

[![Run on Apify Store](https://img.shields.io/badge/Apify%20Store-Run%20FinForge%20MCP-00A859?style=for-the-badge&logo=apify)](https://apify.com/juicy_attic/finforge-mcp)
[![MCP Streamable HTTP](https://img.shields.io/badge/MCP-Streamable%20HTTP-5144DC?style=for-the-badge)](https://apify.com/juicy_attic/finforge-mcp)

[![FinForge MCP connector](https://glama.ai/mcp/connectors/io.github.maudie0308/finforge-mcp/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.maudie0308/finforge-mcp)

> **Hosted Cloud Endpoint (Live on Apify Store)**: [`https://apify.com/juicy_attic/finforge-mcp`](https://apify.com/juicy_attic/finforge-mcp) · **OAuth MCP Gateway**: `https://mcp.apify.com/?actors=juicy_attic/finforge-mcp` · **Studio Catalog**: [`https://maudie0308.github.io/max-ai-studio/`](https://maudie0308.github.io/max-ai-studio/)

Give AI agents (**Claude Desktop, Cursor, Windsurf, VS Code, ChatGPT, Codex**) and workflow pipelines (**n8n, Make, Zapier**) **deterministic financial calculations, official ECB FX rates, World Bank macroeconomic series, anti-lookahead OHLCV backtesting, SaaS unit-economics modeling, and ISO/PCI-safe financial identifier validation** — in sub-second execution with **zero fragile scraping and zero external API keys required**.

Built as an **Apify Standby MCP Server + Batch Actor** with transparent **Pay-Per-Event (PPE)** billing. Invalid inputs and failed runs are **never billed ($0)**.

---

## Free Trial & Transparent Pricing

- **Apify Free Plan includes $5/month in free platform credits** (no credit card required to start) — enough for **1,250 FX conversions** (`$0.004`/call), **1,000 financial ID/invoice validation batches** (`$0.005`/call), **833 World Bank macro queries** (`$0.006`/call), **500 SaaS unit-economics models** (`$0.010`/call), or **333 anti-lookahead OHLCV backtests** (`$0.015`/call) every month.
- **$0 billed on errors:** Invalid inputs, malformed OHLCV bars, and failed upstream requests never trigger a tool charge (`Actor.charge()` runs only after non-empty output succeeds).
- **Zero-config batch demo:** Open [FinForge MCP on Apify Store](https://apify.com/juicy_attic/finforge-mcp), click **Try for free**, and hit **Start** — all five tools include offline-safe deterministic prefills.

| Tool / Action | Billing Event | Price (USD / Call) | Calls per $5 Credit | What It Delivers |
| :--- | :--- | :---: | :---: | :--- |
| **`convert_fx_rates`** | `fx-converted` | `$0.004` | 1,250 | Multi-currency conversions using official free Frankfurter/ECB rates (single-date or historical ranges) or offline `customRates`, plus basis-point (`spreadBps`) effective rate & spread cost breakdown. |
| **`fetch_worldbank_macro`** | `macro-fetched` | `$0.006` | 833 | Queries World Bank v2 API for `GDP`, `GDP_GROWTH`, `CPI_INFLATION`, `UNEMPLOYMENT`, `POPULATION`, `EXPORTS_PCT_GDP` (or any raw WB indicator code) across ISO countries & year ranges, returning clean JSON time series + YoY growth stats & CAGR (supports offline `mockSeries`). |
| **`backtest_ohlcv_strategy`** | `strategy-backtested` | `$0.015` | 333 | Pure TypeScript anti-lookahead T+1 next-open OHLCV backtest engine (`sma_cross`, `ema_trend`, `bollinger_reversion`, `donchian_breakout`, `rsi_momentum`, `compare_all`) with commission & slippage, In-Sample vs Out-of-Sample overfit audit, Sharpe, Sortino, Max Drawdown, CAGR, Win Rate, Profit Factor, and trades ledger. *(Historical research & educational analytics only — not financial advice.)* |
| **`model_saas_economics`** | `saas-modeled` | `$0.010` | 500 | Deterministic SaaS unit-economics & 24-month cohort projector calculating LTV, LTV/CAC ratio, CAC payback months, operational break-even month, cash runway, ARR at Month 12 & 24, a 3×3 Churn × ARPU sensitivity matrix, and full monthly cash-flow table. |
| **`validate_financial_ids`** | `financial-ids-validated` | `$0.005` | 1,000 | Batch validator for IBAN (ISO 13616 mod-97 across 85+ countries), PCI-safe masked card BIN/Luhn checksums, 27 EU VAT + XI regex & country lookup, LEI (ISO 17442 mod-97), and invoice line-item subtotal/tax/total reconciliation. |

> *Pricing reflects Apify Free-tier PPE rates. Paid Apify tiers receive automatic volume discounts (Bronze 10% off, Silver 20% off, Gold 30% off). Apify platform actor-start fee (`apify-actor-start`) is `$0.00005` per GB start.*

---

## 1-Click MCP Connect (Claude Desktop, Cursor, Windsurf, VS Code, n8n)

### Option 1 — Apify Hosted OAuth Gateway (No Manual API Token Needed)

Use Apify's OAuth-enabled MCP endpoint in Claude Connectors, Cursor, or any OAuth-capable MCP client:

```text
https://mcp.apify.com/?actors=juicy_attic/finforge-mcp
```

### Option 2 — Direct Standby Streamable HTTP (`/mcp`)

Use your Apify API token (`Authorization: Bearer <YOUR_APIFY_TOKEN>`) for sub-second stateless MCP calls:

- **Cursor (`~/.cursor/mcp.json`) / Windsurf (`~/.codeium/windsurf/mcp_config.json`):**

```json
{
  "mcpServers": {
    "finforge": {
      "url": "https://juicy-attic--finforge-mcp.apify.actor/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_APIFY_TOKEN>"
      }
    }
  }
}
```

- **VS Code (`.vscode/mcp.json`):**

```json
{
  "servers": {
    "finforge": {
      "type": "http",
      "url": "https://juicy-attic--finforge-mcp.apify.actor/mcp",
      "headers": {
        "Authorization": "Bearer ${input:apify_token}"
      }
    }
  }
}
```

- **Claude Desktop (`claude_desktop_config.json` via `mcp-remote`):**

```json
{
  "mcpServers": {
    "finforge": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://juicy-attic--finforge-mcp.apify.actor/mcp",
        "--header",
        "Authorization: Bearer <YOUR_APIFY_TOKEN>"
      ]
    }
  }
}
```

- **n8n (HTTP Request Node):**
  - **Method:** `POST`
  - **URL:** `https://juicy-attic--finforge-mcp.apify.actor/api/tools/convert_fx_rates`
  - **Header:** `Authorization: Bearer {{$env.APIFY_TOKEN}}` and `Content-Type: application/json`
  - **Body (JSON):** Tool arguments directly (see cURL examples below).

---

## Example Output

Calling `convert_fx_rates` with a `35` bps spread returns exact mid-market rates, effective post-spread rates, and spread costs in both base and quote currencies:

```json
{
  "action": "convert_fx_rates",
  "source": "custom_rates",
  "mode": "single",
  "base": "USD",
  "amount": 10000,
  "spreadBps": 35,
  "date": "custom",
  "conversions": [
    {
      "currency": "EUR",
      "rate": 0.9215,
      "midAmount": 9215,
      "effectiveRate": 0.918275,
      "effectiveAmount": 9182.7475,
      "spreadBps": 35,
      "spreadCostBase": 35,
      "spreadCostQuote": 32.2525
    },
    {
      "currency": "GBP",
      "rate": 0.788,
      "midAmount": 7880,
      "effectiveRate": 0.785242,
      "effectiveAmount": 7852.42,
      "spreadBps": 35,
      "spreadCostBase": 35,
      "spreadCostQuote": 27.58
    },
    {
      "currency": "JPY",
      "rate": 154.25,
      "midAmount": 1542500,
      "effectiveRate": 153.710125,
      "effectiveAmount": 1537101.25,
      "spreadBps": 35,
      "spreadCostBase": 35,
      "spreadCostQuote": 5398.75
    }
  ],
  "summary": {
    "currencies": 3,
    "spreadBps": 35
  }
}
```

---

## Why FinForge MCP?

LLMs routinely hallucinate arithmetic, miscompute ISO mod-97 checksums, introduce subtle lookahead bias into trading backtests, and stumble on multi-month SaaS cohort math. FinForge MCP offloads those calculations to a pure TypeScript deterministic engine + official public economic APIs.

- **5 High-Value Financial Tools in 1 Endpoint**: FX conversion + spreads, World Bank macro time series, anti-lookahead quant backtesting, SaaS financial modeling, and batch financial ID + invoice validation.
- **Native MCP Streamable HTTP (`/mcp`)**: Drop directly into Claude Desktop, Cursor, Windsurf, VS Code, Codex, or Apify MCP (`mcp.apify.com`).
- **Dual Standby + Batch Mode**: Sub-second stateless HTTP calls for agents **and** classic Apify Console / API / n8n batch runs with Dataset + Key-Value Store `OUTPUT`.
- **PCI-Safe & Zero-Flake**: Card BIN/Luhn checks strictly mask output and never echo full digits; every tool also supports offline deterministic inputs (`customRates`, `mockSeries`) for reproducible CI/smoke workflows.

---

## Direct REST & Batch Examples

### Direct REST (n8n / Make / cURL)

**Model SaaS unit economics & 24-month runway:**

```bash
curl -X POST "https://juicy-attic--finforge-mcp.apify.actor/api/tools/model_saas_economics" \
  -H "Authorization: Bearer <YOUR_APIFY_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "startingMrr": 2000,
    "monthlyNewCustomers": 25,
    "arpu": 49,
    "monthlyChurnPct": 4,
    "grossMarginPct": 85,
    "cac": 180,
    "monthlyFixedCosts": 6000,
    "startingCash": 50000
  }'
```

**Convert FX with a 50 bps spread (live ECB or offline `customRates`):**

```bash
curl -X POST "https://juicy-attic--finforge-mcp.apify.actor/api/tools/convert_fx_rates" \
  -H "Authorization: Bearer <YOUR_APIFY_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 10000,
    "base": "USD",
    "symbols": ["EUR", "GBP", "JPY"],
    "spreadBps": 50
  }'
```

**Batch-validate IBAN, masked card BIN/Luhn, EU VAT, LEI, and an invoice:**

```bash
curl -X POST "https://juicy-attic--finforge-mcp.apify.actor/api/tools/validate_financial_ids" \
  -H "Authorization: Bearer <YOUR_APIFY_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "ibans": ["DE89370400440532013000"],
    "cards": ["4242424242424242"],
    "euVats": ["DE123456789"],
    "leis": ["5493001KJTIIGC8Y1R12"],
    "invoices": [
      {
        "invoiceId": "INV-2026-001",
        "currency": "USD",
        "lineItems": [
          { "description": "Pro Plan", "quantity": 10, "unitPrice": 49 }
        ],
        "invoiceTaxRatePct": 10,
        "claimedSubtotal": 490,
        "claimedTax": 49,
        "claimedTotal": 539
      }
    ]
  }'
```

### Batch Mode (Apify Console / API)

Pass `action` and its matching payload object (see `.actor/input_schema.json` for offline-safe prefills across all 5 tools):

```json
{
  "action": "convert_fx_rates",
  "convert_fx_rates": {
    "amount": 10000,
    "base": "USD",
    "symbols": ["EUR", "GBP", "JPY"],
    "spreadBps": 35,
    "customRates": { "EUR": 0.9215, "GBP": 0.788, "JPY": 154.25 }
  }
}
```

---

## FAQ

**Why does opening the Standby URL directly in a browser return `HTTP 401`?**  
Apify Standby Actors require `Authorization: Bearer <YOUR_APIFY_TOKEN>` on direct `/mcp` and `/api/tools/*` calls. To connect without manually managing a token header, use **Option 1** (`https://mcp.apify.com/?actors=juicy_attic/finforge-mcp`) via OAuth.

**Where are calculation results stored?**  
In MCP and REST Standby mode, the complete JSON payload is returned immediately in the HTTP response. In Batch mode, results are saved to both the Actor's **Default Dataset** and the **Default Key-Value Store** under `OUTPUT`.

**Am I billed if my input fails validation or an upstream API errors?**  
No — schema validation failures, oversized batches (> 5 MiB, > 50,000 OHLCV bars, > 200 IDs / 100 invoices), and runtime errors are **$0 (never billed)**. `Actor.charge()` runs only after non-empty JSON output succeeds.

**Can I self-host FinForge MCP with Docker?**  
Yes! FinForge MCP is MIT-licensed and ships with a standalone `Dockerfile.mcp`:

```bash
docker build -f Dockerfile.mcp -t finforge-mcp .
docker run --rm -p 8080:8080 finforge-mcp
```

---

## Local Development & Verification

```bash
npm install
npm run typecheck
npm run build
npm test
npm run start:mcp
```

- Health check: `GET http://localhost:8080/health`
- OpenAPI 3.1.0 schema: `GET http://localhost:8080/openapi.json`
- MCP endpoint: `POST http://localhost:8080/mcp`
- Limits: 5 MiB max payload, 50,000 OHLCV bars max, 200 IDs / 100 invoices per batch.
- Disclaimer: `backtest_ohlcv_strategy` is strictly historical research and educational analytics, not investment or financial advice.

---

## Custom Enterprise / Self-Hosted Support

Need custom quantitative indicators, enterprise ERP/invoice reconciliation connectors, or dedicated commercial support for self-hosted deployments?

[![Commercial Support](https://img.shields.io/badge/PayPal-Commercial%20License-00457C?style=for-the-badge&logo=paypal)](https://paypal.me/maxmaudie0308)
