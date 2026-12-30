import _ from "lodash";
import { DateTime } from "luxon";
import { ActualConfig } from "../commands/actual";
import {
  ActualClient,
  CliActualClient,
  Account,
  Payee,
  Schedule,
  Transaction,
  CreateScheduleInput,
} from "../clients/actualClient";

type Flatten<T> = { [K in keyof T]: T[K] } & {};

type CreditCardScheduleEntity = Flatten<
  Schedule & {
    name: string;
    statement: {
      startDate: DateTime;
      closeDate: DateTime;
    };
  }
>;

type CreateCreditCardScheduleEntity = Omit<
  CreditCardScheduleEntity,
  "id" | "posts_transaction" | "amount" | "amountOp"
>;

type CreditCardInfo = {
  accountId: string;
  paymentDayOfMonth: number;
};

const CREDIT_CARD_ACCOUNTS = {
  "Venture X": {
    accountId: "36e96ed9-5919-4975-a383-0accb2e5c7a5",
    paymentDayOfMonth: 10,
  },
  Savor: {
    accountId: "c5d0a611-d1ab-4128-a407-5deec416b737",
    paymentDayOfMonth: 19,
  },
} as const satisfies Record<string, CreditCardInfo>;

const BANK_ACCOUNT_ID = "7f94ae8a-4acc-44f6-9cc3-c25197eaf04b";
const PAYEE_NAME = "Capital One Credit Card Payment";

const DATETIME_FORMAT = "yyyy-MM-dd";

// this is valid for CapitalOne
export const statementOps = {
  getStartDate: (closeDate: DateTime): DateTime => {
    const daysToSubtract = closeDate.daysInMonth! - 1;
    return closeDate.minus({ days: daysToSubtract });
  },
  getCloseDate: (startDate: DateTime): DateTime => {
    const daysToAdd =
      startDate.set({ month: startDate.month + 1, day: 1 }).daysInMonth! - 1;
    return startDate.plus({ days: daysToAdd });
  },
  getPaymentDate: (
    closeDate: DateTime,
    cardPaymentDayOfMonth: number
  ): DateTime => {
    const nextMonth = closeDate.plus({ months: 1 });
    const targetDay = Math.min(cardPaymentDayOfMonth, nextMonth.daysInMonth!);
    return nextMonth.set({ day: targetDay });
  },
};

const toCreditCardScheduleEntity = (
  schedule: Schedule
): CreditCardScheduleEntity => {
  if (!schedule.name) {
    throw new Error(`Missing schedule name for id '${schedule.id}'!`);
  }

  const nameParts = schedule.name.split(" - ");
  const closeDate = DateTime.fromFormat(nameParts[1], DATETIME_FORMAT);

  if (!closeDate.isValid) {
    throw new Error(
      `Invalid close date '${nameParts[1]}': ${closeDate.invalidExplanation}`
    );
  }

  const startDate = statementOps.getStartDate(closeDate);

  return { ...schedule, name: schedule.name!, statement: { startDate, closeDate } };
};

const createSchedule = async (
  client: ActualClient,
  payeeName: string,
  bankAccountId: string,
  creditCardSchedule: CreateCreditCardScheduleEntity
): Promise<CreditCardScheduleEntity> => {
  const payees: Payee[] = await client.listPayees();
  const payee = _.find(payees, (p) => p.name === payeeName);

  if (!payee) {
    throw new Error(`Failed to find payee with name '${payeeName}'!`);
  }

  const scheduleInput: CreateScheduleInput = {
    name: creditCardSchedule.name,
    date: creditCardSchedule.date,
    amount: 0,
    amountOp: "isapprox",
    account: bankAccountId,
    payee: payee.id,
    posts_transaction: false,
  };

  const scheduleId = await client.createSchedule(scheduleInput);

  const newSchedules: Schedule[] = await client.listSchedules();
  const newSchedule = _.find(newSchedules, (s) => s.id === scheduleId);

  if (!newSchedule) throw new Error("Failed to create a new schedule!");

  return toCreditCardScheduleEntity(newSchedule);
};

const getSortedExistingCreditCardSchedule = (
  creditCardName: string,
  existingSchedules: Schedule[]
): CreditCardScheduleEntity[] => {
  const filteredSchedules = existingSchedules.filter(
    (s) => s.name?.startsWith(`${creditCardName} - `) ?? false
  );

  const sortedSchedules = _.sortBy(filteredSchedules, (s) => s.name);

  return sortedSchedules.map(toCreditCardScheduleEntity);
};

const getOrCreateNextStatementSchedule = async (
  client: ActualClient,
  today: DateTime,
  creditCardName: string,
  creditCardInfo: CreditCardInfo,
  existingSchedules: Schedule[]
): Promise<CreditCardScheduleEntity> => {
  const existingCreditCardSchedules: CreditCardScheduleEntity[] =
    getSortedExistingCreditCardSchedule(creditCardName, existingSchedules);

  const targetSchedule = existingCreditCardSchedules.find(
    (s) => s.statement.closeDate >= today
  );

  if (targetSchedule) {
    console.log(`Found current schedule`);
    return targetSchedule;
  }

  let candidateNextStatement = _.last(existingCreditCardSchedules)!.statement;

  // in case our latest schedule is old, we'll need this loop to continue calculating the closing date
  while (candidateNextStatement.closeDate < today) {
    const nextStartDate = candidateNextStatement.closeDate.plus({ day: 1 });
    const nextCloseDate = statementOps.getCloseDate(nextStartDate);
    candidateNextStatement = {
      startDate: nextStartDate,
      closeDate: nextCloseDate,
    };
  }

  const paymentDate = statementOps.getPaymentDate(
    candidateNextStatement.closeDate,
    creditCardInfo.paymentDayOfMonth
  );

  const creditCardSchedule: CreateCreditCardScheduleEntity = {
    name: `${creditCardName} - ${candidateNextStatement.closeDate.toFormat(
      DATETIME_FORMAT
    )}`,
    statement: candidateNextStatement,
    date: paymentDate.toFormat(DATETIME_FORMAT),
  };

  console.log(
    `No existing schedule found, creating a new one... (${creditCardSchedule.name})`
  );

  return await createSchedule(
    client,
    PAYEE_NAME,
    BANK_ACCOUNT_ID,
    creditCardSchedule
  );
};

// both dates are inclusive (to match actual's getTransactions function)
const sumCompletedTransactionsBetween = async (
  client: ActualClient,
  accountId: string,
  startDate: DateTime,
  closeDate: DateTime
): Promise<number> => {
  const transactions: Transaction[] = await client.listTransactions(
    accountId,
    startDate.toFormat(DATETIME_FORMAT),
    closeDate.toFormat(DATETIME_FORMAT)
  );

  const completedTransactions = _.sortBy(
    transactions.filter((t) => !!t.cleared),
    (t) => t.date
  );

  return completedTransactions.reduce((sum, t) => {
    // only sum negative transactions
    if (t.amount < 0) {
      const newSum = sum + t.amount;

      console.log(
        `Summing transaction '${t.date} - ${t.notes}: ${t.amount}' (${
          newSum / 100
        })`
      );

      return newSum;
    }

    console.log(`Ignoring transaction '${t.date} - ${t.notes}: ${t.amount}'`);

    return sum;
  }, 0);
};

export const banksync = async (config: ActualConfig): Promise<void> => {
  const client = new CliActualClient(config);

  const accounts: Account[] = await client.listAccounts();
  for (const account of accounts) {
    await client.bankSync(account.id);
  }
};

export const updateCreditCardSchedules = async (
  config: ActualConfig
): Promise<void> => {
  const client = new CliActualClient(config);

  const today = DateTime.now().startOf("day");

  const existingSchedules: Schedule[] = await client.listSchedules();

  for (const name in CREDIT_CARD_ACCOUNTS) {
    try {
      console.log(`Working on card '${name}'...`);

      const creditCardInfo =
        CREDIT_CARD_ACCOUNTS[name as keyof typeof CREDIT_CARD_ACCOUNTS];

      const statementSchedule: CreditCardScheduleEntity =
        await getOrCreateNextStatementSchedule(
          client,
          today,
          name,
          creditCardInfo,
          existingSchedules
        );

      console.log(`Working on updating schedule '${statementSchedule.name}'...`);

      const totalAmount = await sumCompletedTransactionsBetween(
        client,
        creditCardInfo.accountId,
        statementSchedule.statement.startDate,
        statementSchedule.statement.closeDate
      );

      console.log(
        `Calculated total amount between ${statementSchedule.statement.startDate.toFormat(
          DATETIME_FORMAT
        )} and ${statementSchedule.statement.closeDate.toFormat(
          DATETIME_FORMAT
        )}: ${totalAmount}`
      );

      await client.updateSchedule(statementSchedule.id, { amount: totalAmount });

      console.log(`Successfully updated schedule '${statementSchedule.name}'!`);
    } catch (e) {
      console.error(`Failed to update schedule for card '${name}'!`, e);
    }
  }
};
