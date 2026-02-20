/**
 * Token Risk Analysis Agent - LangGraph workflow
 *
 * Pure data-driven: no LLM required.
 * Pipeline: parseInput → fetchMarket → fetchSecurity → analyze → formatReport
 */

import { StateGraph, Annotation, messagesStateReducer, MemorySaver } from "@langchain/langgraph";
import { BaseMessage, AIMessage, HumanMessage } from "@langchain/core/messages";
import { fetchDexScreener, type MarketData } from "./dexscreener.js";
import { fetchGoPlus, resolveChainId, type SecurityData } from "./goplus.js";
import { computeRiskReport, type RiskReport } from "./risk.js";

// ─── State Definition ───────────────────────────────────────────────

export const StateAnnotation = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  // Internal working state
  tokenInput: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  chainInput: Annotation<string>({ reducer: (_, b) => b, default: () => "auto" }),
  marketData: Annotation<MarketData | null>({ reducer: (_, b) => b, default: () => null }),
  securityData: Annotation<SecurityData | null>({ reducer: (_, b) => b, default: () => null }),
  resolvedChain: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  resolvedAddress: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  report: Annotation<RiskReport | null>({ reducer: (_, b) => b, default: () => null }),
  error: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
});

type State = typeof StateAnnotation.State;

// ─── Node 1: Parse Input ────────────────────────────────────────────

async function parseInput(state: State): Promise<Partial<State>> {
  // Extract the last human message
  const lastMsg = [...state.messages].reverse().find((m) => m._getType() === "human");
  if (!lastMsg) {
    return { error: "No input message found" };
  }

  const content = typeof lastMsg.content === "string" ? lastMsg.content : String(lastMsg.content);
  const parsed = parseTokenQuery(content);

  return {
    tokenInput: parsed.token,
    chainInput: parsed.chain,
  };
}

function parseTokenQuery(input: string): { token: string; chain: string } {
  const text = input.trim();

  // Try JSON parse first
  try {
    const obj = JSON.parse(text);
    if (obj.token) return { token: obj.token.trim(), chain: obj.chain || "auto" };
  } catch {}

  // Pattern: "analyze TOKEN on CHAIN"
  const onMatch = text.match(/(?:analyze|check|scan|risk)\s+(\S+)\s+(?:on|chain)\s+(\S+)/i);
  if (onMatch) return { token: onMatch[1], chain: onMatch[2] };

  // Pattern: "TOKEN chain:CHAIN"
  const chainMatch = text.match(/(\S+)\s+chain[:\s]+(\S+)/i);
  if (chainMatch) return { token: chainMatch[1], chain: chainMatch[2] };

  // Pattern: just a token (address or symbol), possibly with leading command words
  const cleaned = text.replace(/^(analyze|check|scan|risk|token)\s+/i, "").trim();
  const parts = cleaned.split(/\s+/);

  return { token: parts[0] || text, chain: parts[1] || "auto" };
}

// ─── Node 2: Fetch Market Data ──────────────────────────────────────

async function fetchMarket(state: State): Promise<Partial<State>> {
  if (state.error) return {};
  if (!state.tokenInput) return { error: "No token specified" };

  const result = await fetchDexScreener(state.tokenInput);

  if (!result.success || !result.data) {
    return {
      marketData: null,
      resolvedChain: state.chainInput !== "auto" ? state.chainInput : "",
      resolvedAddress: state.tokenInput,
    };
  }

  return {
    marketData: result.data,
    resolvedChain: result.data.chain,
    resolvedAddress: result.data.contractAddress,
  };
}

// ─── Node 3: Fetch Security Data ────────────────────────────────────

async function fetchSecurity(state: State): Promise<Partial<State>> {
  if (state.error) return {};

  const address = state.resolvedAddress;
  if (!address) return { securityData: null };

  // Determine chain ID for GoPlus
  let chainId: string | null = null;

  if (state.chainInput !== "auto") {
    chainId = resolveChainId(state.chainInput);
  }
  if (!chainId && state.resolvedChain) {
    chainId = resolveChainId(state.resolvedChain);
  }

  // Default to Ethereum if we can't determine chain
  if (!chainId) chainId = "1";

  // Only fetch for EVM-like addresses
  const isEvmAddress = address.startsWith("0x") && address.length === 42;
  if (!isEvmAddress) {
    return { securityData: null };
  }

  const result = await fetchGoPlus(address, chainId);
  return { securityData: result.success ? result.data : null };
}

// ─── Node 4: Analyze & Score ────────────────────────────────────────

async function analyze(state: State): Promise<Partial<State>> {
  if (state.error) {
    return {
      report: null,
      messages: [
        new AIMessage({ content: `Error: ${state.error}` }),
      ],
    };
  }

  const report = computeRiskReport(
    state.tokenInput,
    state.resolvedChain || state.chainInput,
    state.marketData,
    state.securityData,
  );

  return { report };
}

// ─── Node 5: Format Report ──────────────────────────────────────────

async function formatReport(state: State): Promise<Partial<State>> {
  if (!state.report) {
    return {
      messages: [
        new AIMessage({ content: state.error || "Unable to generate risk report." }),
      ],
    };
  }

  const r = state.report;
  const lines: string[] = [];

  lines.push(`# Token Risk Report: ${r.token}`);
  lines.push(`Chain: ${r.chain} | Generated: ${r.timestamp}`);
  lines.push("");

  // Market Data
  if (r.market) {
    lines.push("## 📊 Market Data");
    lines.push(`- Price: ${r.market.price}`);
    lines.push(`- 24h Change: ${r.market.priceChange24h}`);
    lines.push(`- 24h Volume: $${formatNum(r.market.volume24h)}`);
    lines.push(`- Liquidity: $${formatNum(r.market.liquidity)}`);
    lines.push(`- FDV: $${formatNum(r.market.fdv)}`);
    lines.push(`- DEX: ${r.market.dex} (${r.market.pair})`);
    lines.push("");
  } else {
    lines.push("## 📊 Market Data");
    lines.push("⚠️ No DEX market data available");
    lines.push("");
  }

  // Security
  if (r.security) {
    lines.push("## 🔒 Contract Security");
    lines.push(`- Open Source: ${r.security.openSource ? "✅ Yes" : "❌ No"}`);
    lines.push(`- Proxy Contract: ${r.security.proxy ? "⚠️ Yes" : "✅ No"}`);
    lines.push(`- Mintable: ${r.security.mintable ? "⚠️ Yes" : "✅ No"}`);
    lines.push(`- Honeypot: ${r.security.honeypot ? "🚨 YES" : "✅ No"}`);
    lines.push(`- Buy Tax: ${(parseFloat(r.security.buyTax) * 100).toFixed(1)}%`);
    lines.push(`- Sell Tax: ${(parseFloat(r.security.sellTax) * 100).toFixed(1)}%`);
    lines.push(`- Owner Can Reclaim: ${r.security.canRecoverOwnership ? "⚠️ Yes" : "✅ No"}`);
    lines.push("");
  }

  // Holders
  if (r.holders) {
    lines.push("## 👥 Holder Distribution");
    lines.push(`- Total Holders: ${r.holders.totalHolders}`);
    lines.push(`- Top 5 Concentration: ${r.holders.topHolderConcentration.toFixed(1)}%`);
    if (r.holders.topHolders.length > 0) {
      lines.push("- Top Holders:");
      for (const h of r.holders.topHolders) {
        const short = h.address.slice(0, 6) + "..." + h.address.slice(-4);
        lines.push(`  - ${short}: ${h.percent.toFixed(2)}%`);
      }
    }
    lines.push("");
  }

  // Warnings
  if (r.warnings.length > 0) {
    lines.push("## ⚠️ Risk Indicators");
    for (const w of r.warnings) {
      lines.push(`- ${w}`);
    }
    lines.push("");
  }

  // Score & Summary
  lines.push("## 🎯 Risk Assessment");
  lines.push(`- Score: ${r.riskScore}/10 (${r.riskLevel})`);
  lines.push(`- ${r.summary}`);
  lines.push(`- Recommendation: ${r.recommendation}`);

  const content = lines.join("\n");

  return {
    messages: [new AIMessage({ content })],
  };
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(2) + "K";
  return n.toFixed(2);
}

// ─── Build Graph ────────────────────────────────────────────────────

const workflow = new StateGraph(StateAnnotation)
  .addNode("parseInput", parseInput)
  .addNode("fetchMarket", fetchMarket)
  .addNode("fetchSecurity", fetchSecurity)
  .addNode("analyze", analyze)
  .addNode("formatReport", formatReport)
  .addEdge("__start__", "parseInput")
  .addEdge("parseInput", "fetchMarket")
  .addEdge("fetchMarket", "fetchSecurity")
  .addEdge("fetchSecurity", "analyze")
  .addEdge("analyze", "formatReport")
  .addEdge("formatReport", "__end__");

export const graph = workflow.compile({
  checkpointer: new MemorySaver(),
});

graph.name = "Token Risk Analyzer";
