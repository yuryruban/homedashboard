export function hashPassword(password: string): Promise<string>
export function parsePasswordHash(encoded: string): (password: string) => Promise<boolean>
