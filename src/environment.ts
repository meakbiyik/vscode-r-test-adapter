export function testEnvironment(
    overrides: unknown,
    inherited: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = Object.assign(Object.create(null), inherited);
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
        return env;
    }

    for (const [name, value] of Object.entries(overrides)) {
        if (!name || /[=\0]/.test(name) || typeof value !== "string" || value.includes("\0")) {
            continue;
        }
        // Node passes only the first case-insensitive match to Windows children.
        const key = process.platform === "win32"
            ? Object.keys(env).find((key) => key.toUpperCase() === name.toUpperCase())
            : undefined;
        env[key ?? name] = value;
    }
    return env;
}
