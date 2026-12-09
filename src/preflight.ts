import {
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import type { Config } from "./config";
import { networkPassphrase, rpcOptions } from "./submitter";

export interface ContractState {
  /** Feeder addresses authorized on the contract (`list_feeders`) */
  feeders: string[];
  /** Feed IDs registered on the contract (`list_feeds`) */
  feeds: string[];
}

/**
 * Compare this feeder's setup with what the contract allows, returning a
 * human-readable problem (with the fix) for each mismatch. Empty means OK.
 */
export function findPreflightProblems(
  state: ContractState,
  feederAddress: string,
  activeFeeds: string[]
): string[] {
  const problems: string[] = [];
  if (!state.feeders.includes(feederAddress)) {
    problems.push(
      `Feeder ${feederAddress} is not authorized on the contract, so every ` +
        `submission will be rejected. Ask the admin to run: ` +
        `add_feeder --feeder ${feederAddress}`
    );
  }
  const missing = activeFeeds.filter((feed) => !state.feeds.includes(feed));
  if (missing.length > 0) {
    problems.push(
      `ACTIVE_FEEDS not registered on the contract: ${missing.join(", ")}. ` +
        `Ask the admin to run register_feed for each, or remove them from ACTIVE_FEEDS.`
    );
  }
  return problems;
}

/** Call a read-only contract method via simulation (no fee, nothing submitted). */
async function readContract(
  server: rpc.Server,
  config: Config,
  sourceAddress: string,
  method: string
): Promise<unknown> {
  const account = await server.getAccount(sourceAddress);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: networkPassphrase(config),
  })
    .addOperation(new Contract(config.contractId).call(method))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`${method} failed: ${sim.error}`);
  }
  if (!sim.result) throw new Error(`${method} returned no result`);
  return scValToNative(sim.result.retval);
}

/** Read the feeder allowlist and feed registry from the contract. */
export async function readContractState(config: Config, feederAddress: string): Promise<ContractState> {
  const server = new rpc.Server(config.rpcUrl, rpcOptions(config.rpcUrl));
  const [feeders, feeds] = await Promise.all([
    readContract(server, config, feederAddress, "list_feeders"),
    readContract(server, config, feederAddress, "list_feeds"),
  ]);
  return { feeders: feeders as string[], feeds: feeds as string[] };
}

/**
 * Check at startup that this feeder can actually submit, and log what to fix
 * if not. Never throws: a failed check (e.g. RPC briefly unreachable) only
 * warns, and the feeder keeps running so it starts working as soon as the
 * admin fixes the setup.
 */
export async function runPreflight(config: Config): Promise<string[]> {
  let feederAddress: string;
  try {
    feederAddress = Keypair.fromSecret(config.secretKey).publicKey();
  } catch {
    const problem = "FEEDER_SECRET_KEY is not a valid Stellar secret key";
    console.error(`Preflight: ${problem}`);
    return [problem];
  }

  try {
    const state = await readContractState(config, feederAddress);
    const problems = findPreflightProblems(state, feederAddress, config.activeFeeds);
    if (problems.length === 0) {
      console.log(`Preflight: feeder ${feederAddress} is authorized for ${config.activeFeeds.join(", ")}`);
    }
    problems.forEach((p) => console.error(`Preflight: ${p}`));
    return problems;
  } catch (err) {
    console.warn(`Preflight: could not read contract state (${(err as Error).message}); continuing`);
    return [];
  }
}
