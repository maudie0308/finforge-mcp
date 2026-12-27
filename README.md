# FinForge MCP — FX, World Bank Macro, Anti-Lookahead Backtesting, SaaS Modeling & Financial ID Validation

[![Run on Apify Store](https://img.shields.io/badge/Apify%20Store-Run%20FinForge%20MCP-00A859?style=for-the-badge&logo=apify)](https://apify.com/juicy_attic/finforge-mcp)
[![MCP Streamable HTTP](https://img.shields.io/badge/MCP-Streamable%20HTTP-5144DC?style=for-the-badge)](https://apify.com/juicy_attic/finforge-mcp)
[![Commercial Support](https://img.shields.io/badge/PayPal-Commercial%20License-00457C?style=for-the-badge&logo=paypal)](https://paypal.me/maxmaudie0308)

[![FinForge MCP connector](https://glama.ai/mcp/connectors/io.github.maudie0308/finforge-mcp/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.maudie0308/finforge-mcp)

> **Hosted Cloud Endpoint (Live on Apify Store)**: [`https://apify.com/juicy_attic/finforge-mcp`](https://apify.com/juicy_attic/finforge-mcp) · **Studio Catalog**: [`https://maudie0308.github.io/max-ai-studio/`](https://maudie0308.github.io/max-ai-studio/)

Give AI agents (**Claude, ChatGPT, Codex, Cursor, Windsurf**) and workflow pipelines (**n8n, Make, Zapier**) **deterministic financial calculations, official ECB FX rates, World Bank macroeconomic series, anti-lookahead OHLCV backtesting, SaaS unit-economics modeling, and ISO/PCI-safe financial identifier validation** — in sub-second execution with **zero fragile scraping and zero external API keys required**.

Built as an **Apify Standby MCP Server + Batch Actor** with transparent **Pay-Per-Event (PPE)** billing. Invalid inputs and failed runs are **never billed**.

---

## Why FinForge MCP?

LLMs routinely hallucinate arithmetic, miscompute ISO mod-97 checksums, introduce subtle lookahead bias into trading backtests, and stumble on multi-month SaaS cohort math. FinForge MCP offloads those calculations to a pure TypeScript deterministic engine + official public economic APIs.

- **5 High-Value Financial Tools in 1 Endpoint**: FX conversion + spreads, World Bank macro time series, anti-lookahead quant backtesting, SaaS financial modeling, and batch financial ID + invoice validation.
- **Native MCP Streamable HTTP (`/mcp`)**: Drop directly into Claude, Cursor, Codex, or Apify MCP (`mcp.apify.com`).
- **Dual Standby + Batch Mode**: Sub-second stateless HTTP calls for agents **and** classic Apify Console / API / n8n batch runs with Dataset + Key-Value Store `OUTPUT`.
- **PCI-Safe & Zero-Flake**: Card BIN/Luhn checks strictly mask output and never echo full digits; every tool also supports offline deterministic inputs (`customRates`, `mockSeries`) for reproducible CI/smoke workflows.

---

## Included Tools & Pay-Per-Event Pricing

| Tool / Action | Billing Event | What It Delivers |
| :--- | :--- | :--- |
| **`convert_fx_rates`** | `fx-converted` | Multi-currency conversions using official free Frankfurter/ECB rates (single-date or historical ranges) or offline `customRates`, plus basis-point (`spreadBps`) effective rate & spread cost breakdown. |
| **`fetch_worldbank_macro`** | `macro-fetched` | Queries World Bank v2 API for `GDP`, `GDP_GROWTH`, `CPI_INFLATION`, `UNEMPLOYMENT`, `POPULATION`, `EXPORTS_PCT_GDP` (or any raw WB indicator code) across ISO countries & year ranges, returning clean JSON time series + YoY growth stats & CAGR (supports offline `mockSeries`). |
| **`backtest_ohlcv_strategy`** | `strategy-backtested` | Pure TypeScript anti-lookahead T+1 next-open OHLCV backtest engine (`sma_cross`, `ema_trend`, `bollinger_reversion`, `donchian_breakout`, `rsi_momentum`, `compare_all`) with commission & slippage, In-Sample vs Out-of-Sample overfit audit, Sharpe, Sortino, Max Drawdown, CAGR, Win Rate, Profit Factor, and trades ledger. *(Historical research & educational analytics only — not financial advice.)* |
| **`model_saas_economics`** | `saas-modeled` | Deterministic SaaS unit-economics & 24-month cohort projector calculating LTV, LTV/CAC ratio, CAC payback months, operational break-even month, cash runway, ARR at Month 12 & 24, a 3×3 Churn × ARPU sensitivity matrix, and full monthly cash-flow table. |
| **`validate_financial_ids`** | `financial-ids-validated` | Batch validator for IBAN (ISO 13616 mod-97 across 85+ countries), PCI-safe masked card BIN/Luhn checksums, 27 EU VAT + XI regex & country lookup, LEI (ISO 17442 mod-97), and invoice line-item subtotal/tax/total reconciliation. |

---

## Quick Connect: MCP Client Setup (Claude / Cursor / Codex)

Add FinForge MCP as a remote Streamable HTTP MCP server using your Apify API token:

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

### Direct REST Examples (n8n / Make / cURL)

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

---

## Batch Mode Example (Apify Console / API)

Pass `action` and its matching payload object (see `.actor/input_schema.json` for offline-safe prefills across all 5 tools):

```json
{
  "action": "model_saas_economics",
  "model_saas_economics": {
    "startingMrr": 2000,
    "monthlyNewCustomers": 25,
    "arpu": 49,
    "monthlyChurnPct": 4,
    "grossMarginPct": 85,
    "cac": 180,
    "monthlyFixedCosts": 6000,
    "startingCash": 50000
  }
}
```

Results are stored in both the Actor's **Default Dataset** and the Key-Value Store (`OUTPUT`).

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

## Commercial Support & Custom Workflows

Need custom quantitative indicators, enterprise ERP/invoice reconciliation connectors, or a dedicated commercial license?
- Direct payment / sponsorship via PayPal: https://paypal.me/maxmaudie0308
