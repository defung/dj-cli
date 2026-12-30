import { execFile } from "child_process";
import { promisify } from "util";
import type * as actualApi from "@actual-app/api";

const execFileAsync = promisify(execFile);

export type Account = Awaited<ReturnType<typeof actualApi.getAccounts>>[number];
export type Payee = Awaited<ReturnType<typeof actualApi.getPayees>>[number];
export type Schedule = Awaited<
  ReturnType<typeof actualApi.getSchedules>
>[number];
export type Transaction = Awaited<
  ReturnType<typeof actualApi.getTransactions>
>[number];

export type CreateScheduleInput = Omit<Schedule, "id">;
export type UpdateScheduleInput = { amount: number };

export interface ActualClient {
  listAccounts(): Promise<Account[]>;
  listPayees(): Promise<Payee[]>;
  listSchedules(): Promise<Schedule[]>;
  listTransactions(
    accountId: string,
    startDate: string,
    endDate: string
  ): Promise<Transaction[]>;
  createSchedule(schedule: CreateScheduleInput): Promise<string>;
  updateSchedule(id: string, schedule: UpdateScheduleInput): Promise<void>;
  bankSync(accountId?: string): Promise<void>;
}

export interface ActualClientConfig {
  serverURL: string;
  syncID: string;
  password: string;
  dataDir?: string;
  encryptionPassword?: string;
}

const ACTUAL_BINARY = "actual";

const INSTALL_MESSAGE =
  "Error: @actual-app/cli is not installed or not found on PATH.\n" +
  "Install it globally with: npm install -g @actual-app/cli";

export class CliActualClient implements ActualClient {
  constructor(private readonly config: ActualClientConfig) {}

  private get env(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ACTUAL_SERVER_URL: this.config.serverURL,
      ACTUAL_SYNC_ID: this.config.syncID,
      ACTUAL_PASSWORD: this.config.password,
    };

    if (this.config.dataDir) {
      env.ACTUAL_DATA_DIR = this.config.dataDir;
    }

    if (this.config.encryptionPassword) {
      env.ACTUAL_ENCRYPTION_PASSWORD = this.config.encryptionPassword;
    }

    return env;
  }

  private async runActual(args: string[]): Promise<unknown> {
    try {
      const { stdout } = await execFileAsync(ACTUAL_BINARY, args, {
        env: this.env,
        timeout: 120000,
      });

      return JSON.parse(stdout);
    } catch (error) {
      if (isEnoent(error)) {
        console.error(INSTALL_MESSAGE);
        process.exit(1);
      }

      const stderr = hasStderr(error) ? error.stderr : "";
      throw new Error(
        `actual CLI failed (${args.join(" ")}): ${stderr || String(error)}`
      );
    }
  }

  async listAccounts(): Promise<Account[]> {
    return (await this.runActual([
      "accounts",
      "list",
      "--include-closed",
    ])) as Account[];
  }

  async listPayees(): Promise<Payee[]> {
    return (await this.runActual(["payees", "list"])) as Payee[];
  }

  async listSchedules(): Promise<Schedule[]> {
    return (await this.runActual(["schedules", "list"])) as Schedule[];
  }

  async listTransactions(
    accountId: string,
    startDate: string,
    endDate: string
  ): Promise<Transaction[]> {
    return (await this.runActual([
      "transactions",
      "list",
      "--account",
      accountId,
      "--start",
      startDate,
      "--end",
      endDate,
    ])) as Transaction[];
  }

  async createSchedule(schedule: CreateScheduleInput): Promise<string> {
    const result = (await this.runActual([
      "schedules",
      "create",
      "--data",
      JSON.stringify(schedule),
    ])) as { id: string } | string;

    if (typeof result === "string") {
      return result;
    }

    if (result && typeof result === "object" && "id" in result) {
      return result.id;
    }

    throw new Error(`Unexpected response from createSchedule: ${result}`);
  }

  async updateSchedule(id: string, schedule: UpdateScheduleInput): Promise<void> {
    await this.runActual([
      "schedules",
      "update",
      id,
      "--data",
      JSON.stringify(schedule),
    ]);
  }

  async bankSync(accountId?: string): Promise<void> {
    const args = ["server", "bank-sync"];

    if (accountId) {
      args.push("--account", accountId);
    }

    await this.runActual(args);
  }
}

function isEnoent(error: unknown): error is Error & { code: "ENOENT" } {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as { code: string }).code === "ENOENT"
  );
}

function hasStderr(error: unknown): error is Error & { stderr: string } {
  return (
    error instanceof Error &&
    "stderr" in error &&
    typeof (error as { stderr: unknown }).stderr === "string"
  );
}
