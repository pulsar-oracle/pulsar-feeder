import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import type { Config } from "./config";
import { describeContractError } from "./contract-errors";
import { PermanentError } from "./retry";

const TX_TIMEOUT_SECONDS = 30;
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 30_000;

/** The SDK refuses plain http unless told otherwise; allow it for a local network. */
export function rpcOptions(rpcUrl: string): rpc.Server.Options {
  return { allowHttp: rpcUrl.startsWith("http://") };
}

/** The passphrase transactions are signed for: `NETWORK_PASSPHRASE` if set, else the one for `network`. */
export function networkPassphrase(
  config: Pick<Config, "network" | "networkPassphrase">
): string {
  if (config.networkPassphrase) return config.networkPassphrase;
  return config.network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
}

/**
 * Throw unless the RPC accepted the transaction for inclusion. Errors thrown
 * here are transient: the transaction was never applied, so it's safe to
 * rebuild and resend it.
 */
export function assertAccepted(
  sendResult: Pick<rpc.Api.SendTransactionResponse, "status" | "errorResult">,
  feedId: string
): void {
  switch (sendResult.status) {
    case "PENDING":
    case "DUPLICATE": // already submitted; wait for it like a new one
      return;
    case "TRY_AGAIN_LATER":
      throw new Error(`RPC is congested, asked to retry later (${feedId})`);
    default: {
      let code = "unknown";
      try {
        code = sendResult.errorResult?.result().switch().name ?? code;
      } catch {
        // keep "unknown" if the result can't be decoded
      }
      throw new Error(`Transaction rejected for ${feedId}: ${code}`);
    }
  }
}

async function waitForConfirmation(
  server: rpc.Server,
  hash: string
): Promise<rpc.Api.GetSuccessfulTransactionResponse> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const result = await server.getTransaction(hash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return result;
    }
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      // Applied and failed on-chain: resending would pay the fee again for
      // the same outcome, so leave it to the next cycle.
      throw new PermanentError(`Transaction ${hash} failed`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(`Timed out waiting for transaction ${hash} to confirm`);
}

/**
 * Build and submit a Soroban transaction that calls
 * PulsarOracle.submit(feeder, feed_id, value) on Stellar.
 *
 * Throws `PermanentError` for failures retrying won't fix (invalid key,
 * contract rejected the call, transaction failed on-chain), and a plain
 * `Error` for transient ones (network, RPC congestion, timeouts).
 */
export async function submitFeedValue(
  config: Config,
  feedId: string,
  value: bigint
): Promise<string> {
  const server = new rpc.Server(config.rpcUrl, rpcOptions(config.rpcUrl));
  let keypair: Keypair;
  try {
    keypair = Keypair.fromSecret(config.secretKey);
  } catch (err) {
    throw new PermanentError("Invalid FEEDER_SECRET_KEY", { cause: err });
  }
  const feederAddress = Address.fromString(keypair.publicKey());

  const account = await server.getAccount(keypair.publicKey());
  const contract = new Contract(config.contractId);

  const operation = contract.call(
    "submit",
    feederAddress.toScVal(),
    nativeToScVal(feedId, { type: "symbol" }),
    nativeToScVal(value, { type: "i128" })
  );

  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: networkPassphrase(config),
  })
    .addOperation(operation)
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build();

  // Simulate ourselves (rather than prepareTransaction) so a contract
  // rejection, e.g. an unauthorized feeder, is reported as permanent.
  const simulation = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(simulation)) {
    throw new PermanentError(
      `Contract rejected submit for ${feedId}: ${describeContractError(simulation.error)}`
    );
  }
  const prepared = rpc.assembleTransaction(transaction, simulation).build();
  prepared.sign(keypair);

  const sendResult = await server.sendTransaction(prepared);
  assertAccepted(sendResult, feedId);

  await waitForConfirmation(server, sendResult.hash);
  return sendResult.hash;
}
