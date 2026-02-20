/**
 * DexScreener API client - fetches market data for tokens
 */

export interface MarketData {
  price: string;
  priceChange24h: string;
  volume24h: number;
  liquidity: number;
  fdv: number;
  chain: string;
  dex: string;
  pairLabel: string;
  contractAddress: string;
  tokenName: string;
  tokenSymbol: string;
}

export interface DexScreenerResult {
  success: boolean;
  data?: MarketData;
  allPairs?: any[];
  error?: string;
}

async function fetchJson(url: string, timeoutMs = 10000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDexScreener(token: string): Promise<DexScreenerResult> {
  try {
    const isAddress = token.startsWith("0x") || token.length > 20;
    const endpoint = isAddress
      ? `https://api.dexscreener.com/latest/dex/tokens/${token}`
      : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(token)}`;

    const data = await fetchJson(endpoint);
    const pairs = data.pairs || [];

    if (pairs.length === 0) {
      return { success: false, error: "No trading pairs found on DEX" };
    }

    // Pick the pair with highest liquidity
    const sorted = [...pairs].sort((a: any, b: any) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
    const p = sorted[0];

    return {
      success: true,
      data: {
        price: p.priceUsd || "N/A",
        priceChange24h: p.priceChange?.h24 || "0",
        volume24h: p.volume?.h24 || 0,
        liquidity: p.liquidity?.usd || 0,
        fdv: p.fdv || 0,
        chain: p.chainId || "unknown",
        dex: p.dexId || "unknown",
        pairLabel: `${p.baseToken?.symbol || "?"}/${p.quoteToken?.symbol || "?"}`,
        contractAddress: p.baseToken?.address || token,
        tokenName: p.baseToken?.name || "Unknown",
        tokenSymbol: p.baseToken?.symbol || "Unknown",
      },
      allPairs: pairs,
    };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}
