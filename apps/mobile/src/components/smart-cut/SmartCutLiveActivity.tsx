export type SmartCutLiveActivityProps = {
    title: string;
    status: string;
    current: number;
    total: number;
    progress: number;
    complete: boolean;
    doneLabel: string;
    featureLabel: string;
};

type Instance = {
    update(props: SmartCutLiveActivityProps, staleDate?: Date): Promise<void>;
    end(policy?: 'default' | 'immediate', props?: SmartCutLiveActivityProps, contentDate?: Date): Promise<void>;
};

// The installed build does not contain Expo Widgets. Keep Smart Cut fully
// functional and let the existing notification fallback report progress.
const SmartCutLiveActivity = {
    getInstances(): Instance[] { return []; },
    start(): Instance {
        return {
            async update() {},
            async end() {},
        };
    },
};

export default SmartCutLiveActivity;
