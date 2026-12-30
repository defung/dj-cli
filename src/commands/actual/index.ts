import {Command, OptionValues} from '@commander-js/extra-typings';
import {CommandHandler, CommandOption} from '../../types/command';
import {BanksyncCommand} from "./subcommands/banksync";
import {CommandRegistry} from "../../registry/commandRegistry";
import {StatementsyncCommand} from "./subcommands/statementsync";

export interface ActualConfig {
    serverURL: string;
    syncID: string;
    password: string;
    dataDir?: string;
    encryptionPassword?: string;
}

const actualCmdOptions: Record<keyof ActualConfig, CommandOption> = {
    serverURL: {
        flags: '-s, --serverURL <serverURL>',
        description: 'URL of actual server',
        required: false,
    },
    syncID: {
        flags: '-i, --syncID <syncID>',
        description: 'syncID of the actual server',
        required: false
    },
    password: {
        flags: '-p, --password <password>',
        description: 'password of the actual server',
        required: false
    },
    dataDir: {
        flags: '-d, --dataDir <dataDir>',
        description: 'directory to store data (optional; defaults to CLI default)',
        required: false,
    },
    encryptionPassword: {
        flags: '-e, --encryption-password <encryptionPassword>',
        description: 'end-to-end encryption password for the budget file (optional)',
        required: false,
    },
} as const;

const isValidActualConfig = (obj: Record<string, any>): obj is ActualConfig => {
    return !!obj.serverURL && !!obj.syncID && !!obj.password;
}

export const getActualConfig = (cmdOptionValues?: OptionValues): ActualConfig => {
    if (cmdOptionValues && isValidActualConfig(cmdOptionValues)) {
        return {
            serverURL: cmdOptionValues.serverURL,
            syncID: cmdOptionValues.syncID,
            password: cmdOptionValues.password,
            dataDir: cmdOptionValues.dataDir,
            encryptionPassword: cmdOptionValues.encryptionPassword,
        };
    }

    throw new Error(`Missing required options! (${JSON.stringify(cmdOptionValues)})`);
};

const subCommandRegistry = new CommandRegistry(
    new BanksyncCommand(),
    new StatementsyncCommand(),
);

export class ActualCommand implements CommandHandler {
    name = 'actual';
    description = 'Perform actions against an actual instance';

    setup(program: Command): void {
        const actualCommand = program
            .command(this.name)
            .description(this.description)

        // options
        Object.values(actualCmdOptions).forEach((option) => {
            if (option.required) {
                actualCommand.requiredOption(option.flags, option.description);
            } else {
                actualCommand.option(option.flags, option.description, option.default);
            }
        })

        subCommandRegistry.setupCommands(actualCommand);
    }
}