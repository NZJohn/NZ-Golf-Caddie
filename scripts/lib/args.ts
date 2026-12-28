/**
 * PowerShell drops the bare `--` in `npm run audit -- --refresh`, so npm keeps the flag for itself
 * and passes it on as an environment variable instead. Accept both.
 */
export const wantsRefresh = (): boolean => process.argv.includes('--refresh') || !!process.env.npm_config_refresh;
