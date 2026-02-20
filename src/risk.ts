/**
 * Risk scoring engine - pure data-driven risk assessment
 */

import type { MarketData } from "./dexscreener.js";
import type { SecurityData } from "./goplus.js";

export interface RiskReport {
  token: string;
  chain: string;
  timestamp: string;
  market: MarketSection | null;
  security: SecuritySection | null;
  holders: HolderSection | null;
  riskScore: number;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  warnings: string[];
  summary: string;
  recommendation: string;
}

interface MarketSection {
  price: string;
  priceChange24h: string;
  volume24h: number;
  liquidity: number;
  fdv: number;
  dex: string;
  pair: string;
}

interface SecuritySection {
  openSource: boolean;
  proxy: boolean;
  mintable: boolean;
  honeypot: boolean;
  buyTax: string;
  sellTax: string;
  canRecoverOwnership: boolean;
}

interface HolderSection {
  totalHolders: string;
  topHolders: { address: string; percent: number }[];
  topHolderConcentration: number;
}

export function computeRiskReport(
  token: string,
  chain: string,
  market: MarketData | null,
  security: SecurityData | null,
): RiskReport {
  let score = 5; // baseline
  const warnings: string[] = [];

  // --- Market risk factors ---
  let marketSection: MarketSection | null = null;
  if (market) {
    marketSection = {
      price: `$${market.price}`,
      priceChange24h: `${market.priceChange24h}%`,
      volume24h: market.volume24h,
      liquidity: market.liquidity,
      fdv: market.fdv,
      dex: market.dex,
      pair: market.pairLabel,
    };

    // Liquidity
    if (market.liquidity < 1000) {
      score += 3;
      warnings.push("CRITICAL: Extremely low liquidity (<$1K) — high rug risk");
    } else if (market.liquidity < 10000) {
      score += 2;
      warnings.push("Low liquidity (<$10K) — elevated risk");
    } else if (market.liquidity < 50000) {
      score += 1;
      warnings.push("Moderate liquidity (<$50K)");
    } else {
      score -= 1;
    }

    // Volume/liquidity ratio (wash trading indicator)
    if (market.liquidity > 0 && market.volume24h / market.liquidity > 5) {
      score += 1;
      warnings.push(`Abnormal volume/liquidity ratio (${(market.volume24h / market.liquidity).toFixed(1)}x) — possible wash trading`);
    }

    // Price change
    const change = parseFloat(market.priceChange24h);
    if (change < -50) {
      score += 2;
      warnings.push(`Severe price drop (${change}%) in 24h`);
    } else if (change < -20) {
      score += 1;
      warnings.push(`Significant price drop (${change}%) in 24h`);
    }

    // Very low FDV can indicate micro-cap risk
    if (market.fdv > 0 && market.fdv < 10000) {
      score += 1;
      warnings.push("Micro-cap token (FDV < $10K)");
    }
  }

  // --- Security risk factors ---
  let securitySection: SecuritySection | null = null;
  if (security) {
    securitySection = {
      openSource: security.isOpenSource,
      proxy: security.isProxy,
      mintable: security.isMintable,
      honeypot: security.isHoneypot,
      buyTax: security.buyTax,
      sellTax: security.sellTax,
      canRecoverOwnership: security.canTakeBackOwnership,
    };

    if (security.isHoneypot) {
      score = 10;
      warnings.push("🚨 HONEYPOT DETECTED — cannot sell tokens");
    }

    if (security.isOpenSource) score -= 1;
    else {
      score += 1;
      warnings.push("Contract is NOT open source");
    }

    if (security.isProxy) {
      score += 1;
      warnings.push("Proxy contract — logic can be changed");
    }

    if (security.isMintable) {
      score += 1;
      warnings.push("Token is mintable — supply can increase");
    }

    if (security.canTakeBackOwnership) {
      score += 1;
      warnings.push("Owner can reclaim ownership");
    }

    const buyTax = parseFloat(security.buyTax) * 100;
    const sellTax = parseFloat(security.sellTax) * 100;
    if (buyTax > 10 || sellTax > 10) {
      score += 1;
      warnings.push(`High tax: buy ${buyTax.toFixed(1)}% / sell ${sellTax.toFixed(1)}%`);
    }
  }

  // --- Holder risk factors ---
  let holderSection: HolderSection | null = null;
  if (security?.topHolders && security.topHolders.length > 0) {
    const topConcentration = security.topHolders.slice(0, 5).reduce((sum, h) => sum + h.percent, 0);
    holderSection = {
      totalHolders: security.holderCount,
      topHolders: security.topHolders.slice(0, 5),
      topHolderConcentration: topConcentration,
    };

    if (topConcentration > 80) {
      score += 2;
      warnings.push(`Top 5 holders control ${topConcentration.toFixed(1)}% — extreme concentration`);
    } else if (topConcentration > 50) {
      score += 1;
      warnings.push(`Top 5 holders control ${topConcentration.toFixed(1)}% — high concentration`);
    }
  }

  // Clamp score
  score = Math.max(1, Math.min(10, score));

  const riskLevel: RiskReport["riskLevel"] =
    score <= 3 ? "LOW" : score <= 6 ? "MEDIUM" : score <= 8 ? "HIGH" : "CRITICAL";

  const summary = buildSummary(token, score, riskLevel, warnings, market, security);
  const recommendation = buildRecommendation(score, riskLevel);

  return {
    token,
    chain: market?.chain || chain,
    timestamp: new Date().toISOString(),
    market: marketSection,
    security: securitySection,
    holders: holderSection,
    riskScore: score,
    riskLevel,
    warnings,
    summary,
    recommendation,
  };
}

function buildSummary(
  token: string,
  score: number,
  level: string,
  warnings: string[],
  market: MarketData | null,
  security: SecurityData | null,
): string {
  const parts: string[] = [];
  parts.push(`Risk analysis for ${token}: Score ${score}/10 (${level}).`);

  if (market) {
    parts.push(`Trading at $${market.price} with $${formatNum(market.liquidity)} liquidity and $${formatNum(market.volume24h)} 24h volume on ${market.dex}.`);
  }

  if (security?.isHoneypot) {
    parts.push("⚠️ HONEYPOT DETECTED. Do NOT buy this token.");
  } else if (warnings.length > 0) {
    parts.push(`Found ${warnings.length} risk indicator(s).`);
  } else {
    parts.push("No major risk indicators found.");
  }

  return parts.join(" ");
}

function buildRecommendation(score: number, level: string): string {
  if (score <= 3) return "Token appears relatively safe based on available data. Always DYOR.";
  if (score <= 6) return "Exercise caution. Review contract details and holder distribution before investing.";
  if (score <= 8) return "High risk detected. Proceed with extreme caution and only with funds you can afford to lose.";
  return "CRITICAL RISK. Strong indicators of scam/rug pull. Avoid this token.";
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(2) + "K";
  return n.toFixed(2);
}
