/**
 * Helpers shared by the JSONC command config and the shell execution path.
 * No vscode import here so these can also be reused by plain Node code.
 */

export interface ShellVariableConfig {
    /** Name used inside {{name}} placeholders. */
    name: string;
    /** Text shown in the VS Code input box. */
    prompt?: string;
    placeHolder?: string;
    defaultValue?: string;
    password?: boolean;
}

export interface CustomShellCommand {
    id: string;
    label: string;
    description?: string;
    /** Free-form category label; commands are grouped by this value. */
    category: string;
    icon?: string;
    /**
     * An array is sent as an argv list with per-argument POSIX quoting (the
     * default for custom commands). A string is passed through as a raw device
     * shell command so shell operators still work.
     */
    command: string | string[];
    variables?: ShellVariableConfig[];
}

export interface ShellCommandsConfig {
    commands: CustomShellCommand[];
}

const VARIABLE = /\{\{\s*([^{}]+?)\s*\}\}/g;

export type CommandStep = string | string[];

function isCommandStep(value: unknown): value is CommandStep {
    return (
        typeof value === 'string' ||
        (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string'))
    );
}

/**
 * Ordered command steps. `command` runs first, then `command1`, `command2`, ...
 * so a multi-step command can be expressed without breaking existing configs.
 */
export function getCommandSteps(command: Record<string, unknown>): CommandStep[] {
    const steps: CommandStep[] = [];
    if (isCommandStep(command.command)) {
        steps.push(command.command);
    }
    const numbered = Object.keys(command)
        .map((key) => {
            const match = /^command(\d+)$/.exec(key);
            return match ? { key, n: Number(match[1]) } : null;
        })
        .filter((v): v is { key: string; n: number } => v !== null)
        .sort((a, b) => a.n - b.n);
    for (const { key } of numbered) {
        const value = command[key];
        if (isCommandStep(value)) {
            steps.push(value);
        }
    }
    return steps;
}

/** Variable names in left-to-right order of first appearance. */
export function extractVariables(command: string | string[]): string[] {
    const text = Array.isArray(command) ? command.join(' ') : command;
    const names: string[] = [];
    for (const match of text.matchAll(VARIABLE)) {
        const name = match[1].trim();
        if (name && !names.includes(name)) {
            names.push(name);
        }
    }
    return names;
}

export function extractVariablesFromCommand(command: Record<string, unknown>): string[] {
    const names: string[] = [];
    for (const step of getCommandSteps(command)) {
        for (const name of extractVariables(step)) {
            if (!names.includes(name)) {
                names.push(name);
            }
        }
    }
    return names;
}

export function substituteVariables(text: string, values: Record<string, string>): string {
    return text.replace(VARIABLE, (_match, name: string) => values[name.trim()] ?? '');
}

/**
 * Accepts both the bare device command and a full `adb -s <id> shell ...` line
 * copied from a terminal. Global adb flags before `shell` are dropped; the
 * selected device from the panel is always authoritative.
 */
export function stripAdbShellPrefix(args: readonly string[]): string[] {
    let index = 0;
    if (args[index] === 'adb') {
        index++;
    }
    while (index < args.length && args[index] !== 'shell') {
        const token = args[index];
        if (['-s', '-p', '-t', '-L'].includes(token)) {
            index += 2;
        } else if (['-e', '-d', '-a', '-l', '-x', '-g'].includes(token)) {
            index++;
        } else {
            break;
        }
    }
    if (args[index] === 'shell') {
        index++;
    }
    return args.slice(index).filter((part) => part.length > 0);
}

const ADB_SHELL_STRING_PREFIX = /^\s*adb(?:\s+-(?:s|p|t|L)\s+\S+|\s+-(?:e|d|a|l|x|g))*\s+shell\s+/;

export function stripAdbShellPrefixFromString(command: string): string {
    return command.replace(ADB_SHELL_STRING_PREFIX, '').trim();
}

/** POSIX single-quote escaping for one argv element on the device shell. */
export function posixQuote(value: string): string {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

function stripJsonComments(text: string): string {
    let result = '';
    let index = 0;
    let inString = false;
    let escaped = false;

    while (index < text.length) {
        const char = text[index];

        if (inString) {
            result += char;
            if (escaped) {
                escaped = false;
            } else if (char === '\\') {
                escaped = true;
            } else if (char === '"') {
                inString = false;
            }
            index++;
            continue;
        }

        if (char === '"') {
            inString = true;
            result += char;
            index++;
            continue;
        }

        if (char === '/' && text[index + 1] === '/') {
            while (index < text.length && text[index] !== '\n') {
                index++;
            }
            continue;
        }

        if (char === '/' && text[index + 1] === '*') {
            index += 2;
            while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
                index++;
            }
            index += 2;
            continue;
        }

        // JSONC allows a trailing comma before } or ].
        if (char === ',') {
            let lookahead = index + 1;
            while (lookahead < text.length && /\s/.test(text[lookahead])) {
                lookahead++;
            }
            if (text[lookahead] === '}' || text[lookahead] === ']') {
                index++;
                continue;
            }
        }

        result += char;
        index++;
    }

    return result;
}

export function parseShellCommandsJsonc(text: string): ShellCommandsConfig {
    const parsed: unknown = JSON.parse(stripJsonComments(text));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as any).commands)) {
        throw new Error('JSONC must contain a "commands" array.');
    }

    const commands: CustomShellCommand[] = [];
    for (const raw of (parsed as any).commands as unknown[]) {
        const item = (raw ?? {}) as Record<string, unknown>;
        const steps = getCommandSteps(item);
        if (
            typeof item.id !== 'string' ||
            typeof item.label !== 'string' ||
            !item.id.trim() ||
            !item.label.trim() ||
            steps.length === 0
        ) {
            continue;
        }
        const normalized: Record<string, unknown> = {
            id: item.id,
            label: item.label,
            description: typeof item.description === 'string' ? item.description : undefined,
            category: typeof item.category === 'string' && item.category ? item.category : 'other',
            icon: typeof item.icon === 'string' ? item.icon : undefined,
            command: steps[0],
            variables: Array.isArray(item.variables)
                ? (item.variables as ShellVariableConfig[]).filter(
                      (v): v is ShellVariableConfig =>
                          !!v && typeof v.name === 'string' && !!v.name.trim()
                  )
                : undefined,
        };
        for (const key of Object.keys(item)) {
            const match = /^command(\d+)$/.exec(key);
            if (match && isCommandStep(item[key])) {
                normalized[key] = item[key];
            }
        }
        commands.push(normalized as unknown as CustomShellCommand);
    }
    return { commands };
}

export const SHELL_COMMANDS_JSONC_HEADER = `// VS Code Scrcpy Enhanced custom ADB shell commands (JSONC: comments and trailing commas allowed).
// "command" as an array is sent as an argv list and POSIX-quoted per argument, which
// avoids host-terminal and device-shell escaping problems. Use "command": "<text>" only
// when you need shell operators such as | && ; or $VAR.
// Add "command1", "command2", ... to run more commands after the previous one finishes.
// Single-command entries keep using "command".
//
// Variables are written as {{name}}. Each one is prompted for in VS Code, left to right.
// Add a "variables" entry to give an input box a prompt, placeholder or default value.
//
// Example (steps run in order: "command", then "command1", "command2", ...;
// a step runs only if the previous one succeeded, and {{name}} variables are
// shared across all steps):
//   {
//     "id": "device-summary",
//     "label": "Device summary",
//     "category": "custom",
//     "command": ["getprop", "ro.product.model"],
//     "command1": "getprop ro.build.version.release",
//     "command2": "echo Check complete: {{tag}}",
//     "variables": [
//       { "name": "tag", "prompt": "Label for this check", "defaultValue": "device" }
//     ]
//   }
`;

export function stringifyShellCommandsJsonc(config: ShellCommandsConfig): string {
    return `${SHELL_COMMANDS_JSONC_HEADER}{\n    "commands": ${JSON.stringify(config.commands, null, 4)}\n}\n`;
}
