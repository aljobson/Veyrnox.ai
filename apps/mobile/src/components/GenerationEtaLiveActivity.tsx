// Live Activities require the optional native widgets packages. Keep the shared
// props available in builds that do not include that native extension.
export type GenerationEtaLiveActivityProps = {
    title: string;
    caption: string;
    startMs: number;
    endMs: number;
    settled: 'running' | 'done' | 'failed';
    settledLabel: string;
};

const GenerationEtaLiveActivity = null;

export default GenerationEtaLiveActivity;
