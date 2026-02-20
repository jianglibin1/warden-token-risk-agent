# Warden Token Risk Agent

A pure data-driven Token Risk Analysis agent built with LangGraph (TypeScript) for the Warden Protocol ecosystem. No LLM required — fetches real-time data from DexScreener and GoPlus APIs to generate structured risk reports.

## Features

- **Market Data** — Price, liquidity, volume, FDV from DexScreener
- **Contract Security** — Open source, proxy, mintable, honeypot, tax rates from GoPlus
- **Holder Distribution** — Top holder concentration analysis
- **Risk Scoring** — Algorithmic 1-10 risk score with actionable recommendations
- **Multi-format Input** — Accepts token symbols, contract addresses, chain parameters

## Architecture

```
parseInput → fetchMarket → fetchSecurity → analyze → formatReport
```

5-node LangGraph pipeline, fully deterministic, no LLM dependency.

## Quick Start

```bash
npm install
npm test          # Run test queries
npm run dev       # Start LangGraph dev server
```

## Input Formats

```
PEPE
analyze WETH on ethereum
0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48
{"token": "UNI", "chain": "ethereum"}
```

## API Usage (after deployment)

```bash
curl AGENT_URL/runs/wait \
  --request POST \
  --header 'Content-Type: application/json' \
  --header 'x-api-key: YOUR_LANGSMITH_API_KEY' \
  --data '{
    "assistant_id": "token_risk_agent",
    "input": {
      "messages": [{"role": "user", "content": "analyze PEPE"}]
    }
  }'
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `LANGSMITH_API_KEY` | For deployment | LangSmith API key |

No OpenAI key needed — this agent is pure data processing.

## Deployment

### LangSmith Deployments (Recommended)

1. Push to GitHub
2. Go to [LangSmith Deployments](https://smith.langchain.com/deployments)
3. Create new deployment → Connect this repo
4. Set environment variables
5. Deploy

### Self-hosted

```bash
docker build -t warden-token-risk-agent .
docker run -p 8000:8000 warden-token-risk-agent
```

## Risk Score Methodology

| Score | Level | Meaning |
|-------|-------|---------|
| 1-3 | LOW | Relatively safe based on available data |
| 4-6 | MEDIUM | Exercise caution, DYOR |
| 7-8 | HIGH | Significant risk indicators |
| 9-10 | CRITICAL | Strong scam/rug pull indicators |

### Factors Analyzed
- Liquidity depth and volume ratios
- Price volatility (24h change)
- Contract verification status
- Proxy/mintable/honeypot flags
- Buy/sell tax rates
- Holder concentration

## License

MIT
