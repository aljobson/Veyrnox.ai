// The time zone as the database spells it, or null when it is not one. An offset such as +01:00 is not a named zone,
// and an old name is kept as typed because the server knows those too.
export function zoneName(value) {
    const typed = value.trim();
    try {
        const zone = new Intl.DateTimeFormat('en', { timeZone: typed }).resolvedOptions().timeZone;
        if (!typed || /^[+-]/.test(zone)) return null;
        return zone.toLowerCase() === typed.toLowerCase() ? zone : typed;
    } catch { return null; }
}
