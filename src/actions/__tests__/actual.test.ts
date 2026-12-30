import { DateTime } from 'luxon';
import { statementOps, banksync } from '../actual';

jest.mock('child_process', () => ({
  execFile: jest.fn(),
}));

const getMockExecFile = () => jest.requireMock('child_process').execFile as jest.Mock;

describe('statementOps', () => {
    const cardPaymentDayOfMonth = 10;
    const expectedStatementDates = [
        {
            startDate: DateTime.fromISO('2025-11-16'),
            closeDate: DateTime.fromISO('2025-12-16'),
            paymentDate: DateTime.fromISO('2026-01-10'),
        },
        {
            startDate: DateTime.fromISO('2025-12-17'),
            closeDate: DateTime.fromISO('2026-01-16'),
            paymentDate: DateTime.fromISO('2026-02-10'),
        },
        {
            startDate: DateTime.fromISO('2026-01-17'),
            closeDate: DateTime.fromISO('2026-02-13'),
            paymentDate: DateTime.fromISO('2026-03-10'),
        },
        {
            startDate: DateTime.fromISO('2026-02-14'),
            closeDate: DateTime.fromISO('2026-03-16'),
            paymentDate: DateTime.fromISO('2026-04-10'),
        },
    ];

    describe('getStartDate', () => {
        it('should correctly calculate startDate from closeDate', () => {
            expectedStatementDates.forEach(({ startDate, closeDate }) => {
                const result = statementOps.getStartDate(closeDate);
                expect(result).toEqual(startDate);
            });
        });
    });

    describe('getCloseDate', () => {
        it('should correctly calculate closeDate from startDate', () => {
            expectedStatementDates.forEach(({startDate, closeDate}) => {
                const result = statementOps.getCloseDate(startDate);
                expect(result).toEqual(closeDate);
            });
        });
    });

    describe('getPaymentDate', () => {
        it('should correctly calculate paymentDate from closeDate', () => {
            expectedStatementDates.forEach(({closeDate, paymentDate}) => {
                const result = statementOps.getPaymentDate(closeDate, cardPaymentDayOfMonth);
                expect(result).toEqual(paymentDate);
            });
        });
    });
});

describe('banksync', () => {
    beforeEach(() => {
        getMockExecFile().mockReset();
    });

    afterEach(() => {
        getMockExecFile().mockReset();
    });

    it('runs bank-sync sequentially to avoid budget lock contention', async () => {
        const accounts = [
            { id: 'account-1', name: 'Checking' },
            { id: 'account-2', name: 'Savings' },
        ];

        let activeBankSyncs = 0;
        let maxConcurrentBankSyncs = 0;

        getMockExecFile().mockImplementation(
            (
                _file: string,
                args: string[],
                _options: unknown,
                callback: (error: Error | null, result: { stdout: string }) => void
            ) => {
                if (args[0] === 'accounts' && args[1] === 'list') {
                    callback(null, { stdout: JSON.stringify(accounts) });
                    return;
                }

                if (args[0] === 'server' && args[1] === 'bank-sync') {
                    activeBankSyncs++;
                    maxConcurrentBankSyncs = Math.max(
                        maxConcurrentBankSyncs,
                        activeBankSyncs
                    );

                    setTimeout(() => {
                        activeBankSyncs--;
                        callback(null, { stdout: 'null' });
                    }, 50);
                    return;
                }

                callback(null, { stdout: 'null' });
            }
        );

        await banksync({
            serverURL: 'http://actual.test',
            syncID: 'sync-id',
            password: 'password',
        });

        expect(getMockExecFile()).toHaveBeenCalledTimes(3); // listAccounts + 2 bankSyncs
        expect(maxConcurrentBankSyncs).toBe(1);
    });
});
