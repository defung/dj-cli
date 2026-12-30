import { CliActualClient } from "../actualClient";

const mockExecFile = jest.fn();

jest.mock("child_process", () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
}));

describe("CliActualClient", () => {
  beforeEach(() => {
    mockExecFile.mockReset();
    mockExecFile.mockImplementation(
      (
        _file: string,
        _args: string[],
        _options: unknown,
        callback: (error: Error | null, result: { stdout: string }) => void
      ) => {
        callback(null, { stdout: "[]" });
      }
    );
  });

  it("passes ACTUAL_ENCRYPTION_PASSWORD when encryptionPassword is configured", async () => {
    const client = new CliActualClient({
      serverURL: "http://actual.test",
      syncID: "sync-id",
      password: "server-password",
      encryptionPassword: "encryption-password",
    });

    await client.listAccounts();

    expect(mockExecFile).toHaveBeenCalledTimes(1);
    const [, , options] = mockExecFile.mock.calls[0] as [
      string,
      string[],
      { env: NodeJS.ProcessEnv }
    ];
    expect(options.env.ACTUAL_ENCRYPTION_PASSWORD).toBe("encryption-password");
    expect(options.env.ACTUAL_PASSWORD).toBe("server-password");
    expect(options.env.ACTUAL_SERVER_URL).toBe("http://actual.test");
    expect(options.env.ACTUAL_SYNC_ID).toBe("sync-id");
  });

  it("does not set ACTUAL_ENCRYPTION_PASSWORD when not configured", async () => {
    process.env.ACTUAL_ENCRYPTION_PASSWORD = "from-shell";
    const client = new CliActualClient({
      serverURL: "http://actual.test",
      syncID: "sync-id",
      password: "server-password",
    });

    await client.listAccounts();

    expect(mockExecFile).toHaveBeenCalledTimes(1);
    const [, , options] = mockExecFile.mock.calls[0] as [
      string,
      string[],
      { env: NodeJS.ProcessEnv }
    ];
    expect(options.env.ACTUAL_ENCRYPTION_PASSWORD).toBe("from-shell");

    delete process.env.ACTUAL_ENCRYPTION_PASSWORD;
  });
});
