// The Library tab stays mounted behind the other tabs, so focus alone does not
// tell it that a creation was started or finished somewhere else. Writers call
// noteLibraryChanged(); the Library reloads its first page when it hears one.
type Listener = () => void;
const listeners = new Set<Listener>();

export function noteLibraryChanged(): void {
    for (const listener of [...listeners]) {
        try { listener(); } catch { /* One listener's failure must not hide the change from the others. */ }
    }
}

export function onLibraryChanged(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function createReloadCoalescer(load: () => Promise<void>): () => Promise<void> {
    let active: Promise<void> | null = null;
    let pending = false;
    return () => {
        if (active) {
            pending = true;
            return active;
        }
        active = (async () => {
            try {
                do {
                    pending = false;
                    await load();
                } while (pending);
            } finally { active = null; }
        })();
        return active;
    };
}
