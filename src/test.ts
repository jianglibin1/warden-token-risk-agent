/**
 * Local test script for the Token Risk Analysis agent
 */

import { graph } from "./graph.js";
import { HumanMessage } from "@langchain/core/messages";

async function test(query: string) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Query: "${query}"`);
  console.log("=".repeat(60));

  try {
    const result = await graph.invoke(
      { messages: [new HumanMessage(query)] },
      { configurable: { thread_id: `test-${Date.now()}` } },
    );

    const lastMsg = result.messages[result.messages.length - 1];
    console.log("\nResponse:");
    console.log(typeof lastMsg.content === "string" ? lastMsg.content : JSON.stringify(lastMsg.content));

    if (result.report) {
      console.log("\nStructured Report (JSON):");
      console.log(JSON.stringify(result.report, null, 2));
    }
  } catch (e: any) {
    console.error("Error:", e.message);
  }
}

async function main() {
  // Test 1: Search by symbol
  await test("PEPE");

  // Test 2: Search with chain
  await test("analyze WETH on ethereum");

  // Test 3: Contract address (USDC on Ethereum)
  await test("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");

  console.log("\n✅ All tests completed");
}

main().catch(console.error);
