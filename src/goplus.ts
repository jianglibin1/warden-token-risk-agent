/**
 * GoPlus API client - fetches contract security and holder data
 */

export interface SecurityData {
  isOpenSource: boolean;
  isProxy: boolean;
  isMintable: boolean;
  isHoneypot: boolean;
  buyTax: string;
  sellTax: string;
  canTakeBackOwnership: boolean;
  holderCount: string;
  topHolders: { address: string; percent: number }[];
  ownerAddress: string;
  creatorAddress: string;
}

export interface GoPlusResult {
  success: boolean;
  data?: SecurityData;
  error?: string;
}

const CHAIN_MAP: Record<string, string> = {
  ethereum: "1", eth: "1",
  bsc: "56", bnb: "56",
  polygon: "137", matic: "137",
  arbitrum: "42161", arb: "42161",
  base: "8453",
  optimism: "10", op: "10",
  avalanche: "43114", avax: "43114",
  fantom: "250", ftm: "250",
  solana: "solana", sol: "solana",
};

// Map DexScreener chainId to GoPlus chainId
const DEXSCREENER_CHAIN_MAP: Record<string, string> = {
  ethereum: "1",
  bsc: "56",
  polygon: "137",
  arbitrum: "42161",
  base: "8453",
  optimism: "10",
  avalanche: "43114",
  fantom: "250",
  solana: "solana",
};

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

export function resolveChainId(chain: string): string | null {
  const lower = chain.toLowerCase().trim();
  return CHAIN_MAP[lower] || DEXSCREENER_CHAIN_MAP[lower] || null;
}

export async function fetchGoPlus(contractAddress: string, chainId: string): Promise<GoPlusResult> {
  // GoPlus doesn't support Solana token_security the same way
  if (chainId === "solana") {
    return { success: false, error: "GoPlus token_security not available for Solana" };
  }

  try {
    const url = `https://api.gopluslabs.com/api/v1/token_security/${chainId}?contract_addresses=${contractAddress}`;
    const data = await fetchJson(url);
    const info = data?.result?.[contractAddress.toLowerCase()];

    if (!info) {
      return { success: false, error: "No security data found for this contract" };
    }

    const topHolders = (info.holders || []).slice(0, 10).map((h: any) => ({
      address: h.address,
      percent: parseFloat(h.percent) * 100,
    }));

    return {
      success: true,
      data: {
        isOpenSource: info.is_open_source === "1",
        isProxy: info.is_proxy === "1",
        isMintable: info.is_mintable === "1",
        isHoneypot: info.is_honeypot === "1",
        buyTax: info.buy_tax || "0",
        sellTax: info.sell_tax || "0",
        canTakeBackOwnership: info.can_take_back_ownership === "1",
        holderCount: info.holder_count || "N/A",
        topHolders,
        ownerAddress: info.owner_address || "N/A",
        creatorAddress: info.creator_address || "N/A",
      },
    };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}
