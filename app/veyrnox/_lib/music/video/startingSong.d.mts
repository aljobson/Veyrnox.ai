export declare function validSavedAt(value: unknown): value is string;
export declare function startingSong<S extends { version_id?: string | null; audio_url?: string | null; created_at?: string | null }, D> (input: { songs?: readonly S[]; draft?: { song: D; savedAt?: string } | null }): { song: S; resumeDraft: false } | { song: D; resumeDraft: true } | null;
export declare function refusedStartingSong(error: { status?: number; code?: string } | null | undefined): boolean;
